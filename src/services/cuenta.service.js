// Cuenta del usuario con correo: registro con confirmación, reset de
// contraseña, cambio de correo y de contraseña.
//
// Sin correo se sigue entrando como siempre; el correo solo sirve para
// recuperar la contraseña. Los enlaces son de un solo uso y en la base de
// datos solo queda su hash.
const bcrypt = require('bcrypt')
const { query, SCHEMA } = require('../config/db')
const correo = require('../lib/correo')
const { normalizarIdioma, POR_DEFECTO } = require('../lib/idioma')
const {
  ESPERA_MS, ErrorCuenta, normalizarEmail, esEmail, esPassword, validarRegistro,
  nuevoToken, hashToken, expiraEn,
} = require('../lib/cuenta')

const TU = `"${SCHEMA}"."usuarios"`
const TT = `"${SCHEMA}"."usuario_token"`
const TR = `"${SCHEMA}"."roles"`
const SALT_ROUNDS = 10

// ¿Hay un enlace vigente de ese tipo y correo, de otro usuario?
const emailPendienteDeOtro = async (email, userId = null) => {
  const { rows } = await query(
    `SELECT 1 FROM ${TT} WHERE lower(email) = $1 AND usado_at IS NULL AND expira > now()
       AND tipo IN ('registro', 'correo') AND ($2::int IS NULL OR user_id <> $2) LIMIT 1`,
    [email, userId])
  return rows.length > 0
}
const emailEnUso = async (email, userId = null) => {
  const { rows } = await query(
    `SELECT 1 FROM ${TU} WHERE lower(user_email) = $1 AND ($2::int IS NULL OR user_id <> $2) LIMIT 1`,
    [email, userId])
  return rows.length > 0
}

// Un registro sin confirmar cuyo enlace ya venció libera su usuario y su
// correo: nunca entró, así que no tiene nada asociado.
const limpiarRegistrosVencidos = async () => {
  await query(
    `DELETE FROM ${TU} u WHERE u.user_activo = false
       AND NOT EXISTS (SELECT 1 FROM ${TT} t WHERE t.user_id = u.user_id AND t.tipo = 'registro'
                         AND t.usado_at IS NULL AND t.expira > now())`)
}

// Guarda el token y manda el correo. Si el correo falla, el token se borra
// para que se pueda pedir otro sin esperar.
const crearYEnviar = async (tipo, { user_id, user_name, email, idioma }) => {
  const token = nuevoToken()
  const { rows } = await query(
    `INSERT INTO ${TT} (user_id, tipo, token_hash, email, expira) VALUES ($1, $2, $3, $4, $5) RETURNING token_id`,
    [user_id, tipo, hashToken(token), email, expiraEn(tipo)])
  try {
    await correo.enviar(tipo, { para: email, user_name, token, idioma: normalizarIdioma(idioma) || POR_DEFECTO })
  } catch (e) {
    await query(`DELETE FROM ${TT} WHERE token_id = $1`, [rows[0].token_id])
    console.error('No se pudo enviar el correo:', e.message)
    throw new ErrorCuenta(502, 'No se pudo enviar el correo. Inténtalo de nuevo en unos minutos.')
  }
}

// ¿Se mandó un correo de este tipo a este usuario hace menos de un minuto?
const muyPronto = async (user_id, tipo) => {
  const { rows } = await query(
    `SELECT 1 FROM ${TT} WHERE user_id = $1 AND tipo = $2 AND created_at > now() - ($3 || ' milliseconds')::interval LIMIT 1`,
    [user_id, tipo, String(ESPERA_MS)])
  return rows.length > 0
}

// idioma: el de la interfaz al registrarse; queda como preferencia de la cuenta
const registrar = async ({ user_name, user_email, user_password }, idioma = POR_DEFECTO) => {
  validarRegistro({ user_name, user_email, user_password })
  const nombre = String(user_name).trim()
  const email = normalizarEmail(user_email)
  await limpiarRegistrosVencidos()

  const { rows: mismos } = await query(`SELECT 1 FROM ${TU} WHERE lower(user_name) = lower($1)`, [nombre])
  if (mismos.length) throw new ErrorCuenta(409, 'Ese nombre de usuario ya existe.')
  if (await emailEnUso(email) || await emailPendienteDeOtro(email)) {
    throw new ErrorCuenta(409, 'Ese correo ya está asociado a una cuenta.')
  }

  const { rows: rol } = await query(`SELECT role_id FROM ${TR} WHERE role_name = 'trainer'`)
  const hash = await bcrypt.hash(user_password, SALT_ROUNDS)
  const { rows } = await query(
    `INSERT INTO ${TU} (user_name, user_password, role_id, user_activo, idioma) VALUES ($1, $2, $3, false, $4) RETURNING user_id`,
    [nombre, hash, rol[0].role_id, normalizarIdioma(idioma) || POR_DEFECTO])
  const user_id = rows[0].user_id
  try {
    await crearYEnviar('registro', { user_id, user_name: nombre, email, idioma })
  } catch (e) {
    await query(`DELETE FROM ${TU} WHERE user_id = $1`, [user_id])
    throw e
  }
  return { email }
}

// Abre el enlace de registro o de cambio de correo
const confirmar = async (token) => {
  const { rows } = await query(
    `SELECT t.*, u.user_name FROM ${TT} t JOIN ${TU} u ON u.user_id = t.user_id
      WHERE t.token_hash = $1 AND t.tipo IN ('registro', 'correo')`, [hashToken(token)])
  const t = rows[0]
  if (!t) throw new ErrorCuenta(400, 'El enlace no es válido.')
  if (t.usado_at) throw new ErrorCuenta(410, 'Este enlace ya se usó.')
  if (new Date(t.expira) <= new Date()) throw new ErrorCuenta(410, 'El enlace venció. Pide uno nuevo.')
  if (await emailEnUso(normalizarEmail(t.email), t.user_id)) {
    throw new ErrorCuenta(409, 'Ese correo ya quedó asociado a otra cuenta.')
  }
  await query(`UPDATE ${TU} SET user_email = $1, user_activo = true, updated_at = now() WHERE user_id = $2`,
    [normalizarEmail(t.email), t.user_id])
  // Este y cualquier otro enlace pendiente del mismo tipo quedan usados
  await query(`UPDATE ${TT} SET usado_at = now() WHERE user_id = $1 AND tipo = $2 AND usado_at IS NULL`, [t.user_id, t.tipo])
  return { tipo: t.tipo, user_name: t.user_name, email: normalizarEmail(t.email) }
}

// Siempre responde igual, exista o no la cuenta, para no delatar quién está
// registrado. Solo se manda si la cuenta tiene correo confirmado.
const olvide = async (identificador) => {
  const id = String(identificador || '').trim()
  if (!id) throw new ErrorCuenta(400, 'Escribe tu usuario o tu correo.')
  const { rows } = await query(
    `SELECT user_id, user_name, user_email, idioma FROM ${TU}
      WHERE user_activo AND user_email IS NOT NULL AND (lower(user_name) = lower($1) OR lower(user_email) = lower($1))
      LIMIT 1`, [id])
  const u = rows[0]
  if (!u || await muyPronto(u.user_id, 'reset')) return
  await query(`UPDATE ${TT} SET usado_at = now() WHERE user_id = $1 AND tipo = 'reset' AND usado_at IS NULL`, [u.user_id])
  await crearYEnviar('reset', { user_id: u.user_id, user_name: u.user_name, email: u.user_email, idioma: u.idioma })
}

const restablecer = async (token, user_password) => {
  if (!esPassword(user_password)) throw new ErrorCuenta(400, 'La contraseña debe tener al menos 8 caracteres.')
  const { rows } = await query(`SELECT * FROM ${TT} WHERE token_hash = $1 AND tipo = 'reset'`, [hashToken(token)])
  const t = rows[0]
  if (!t) throw new ErrorCuenta(400, 'El enlace no es válido.')
  if (t.usado_at) throw new ErrorCuenta(410, 'Este enlace ya se usó.')
  if (new Date(t.expira) <= new Date()) throw new ErrorCuenta(410, 'El enlace venció. Pide uno nuevo.')
  const hash = await bcrypt.hash(user_password, SALT_ROUNDS)
  await query(`UPDATE ${TU} SET user_password = $1, updated_at = now() WHERE user_id = $2`, [hash, t.user_id])
  await query(`UPDATE ${TT} SET usado_at = now() WHERE user_id = $1 AND tipo = 'reset' AND usado_at IS NULL`, [t.user_id])
}

// Datos de la ventana "Mi cuenta"
const miCuenta = async (user_id) => {
  const { rows } = await query(`SELECT user_name, user_email, idioma FROM ${TU} WHERE user_id = $1`, [user_id])
  if (!rows[0]) throw new ErrorCuenta(404, 'Usuario no encontrado.')
  const { rows: pend } = await query(
    `SELECT email FROM ${TT} WHERE user_id = $1 AND tipo = 'correo' AND usado_at IS NULL AND expira > now()
      ORDER BY created_at DESC LIMIT 1`, [user_id])
  return {
    user_name: rows[0].user_name, user_email: rows[0].user_email,
    idioma: rows[0].idioma || POR_DEFECTO, email_pendiente: pend[0]?.email ?? null,
  }
}

// Idioma de la interfaz ('es' | 'en'), elegido en "Mi cuenta"
const cambiarIdioma = async (user_id, { idioma }) => {
  const i = normalizarIdioma(idioma)
  if (!i) throw new ErrorCuenta(400, 'Idioma no válido.')
  const { rowCount } = await query(
    `UPDATE ${TU} SET idioma = $2, updated_at = now() WHERE user_id = $1`, [user_id, i])
  if (!rowCount) throw new ErrorCuenta(404, 'Usuario no encontrado.')
  return { idioma: i }
}

const verificarPassword = async (user_id, password) => {
  const { rows } = await query(`SELECT user_password FROM ${TU} WHERE user_id = $1`, [user_id])
  if (!rows[0] || !(await bcrypt.compare(String(password || ''), rows[0].user_password))) {
    throw new ErrorCuenta(403, 'La contraseña actual no es correcta.')
  }
}

// Asociar o cambiar el correo: llega un enlace al correo nuevo y se asocia
// al abrirlo. Pide la contraseña actual.
const pedirCambioCorreo = async (user_id, { user_email, user_password }) => {
  const email = normalizarEmail(user_email)
  if (!esEmail(email)) throw new ErrorCuenta(400, 'Escribe un correo válido.')
  await verificarPassword(user_id, user_password)
  const { rows } = await query(`SELECT user_name, user_email, idioma FROM ${TU} WHERE user_id = $1`, [user_id])
  if (normalizarEmail(rows[0].user_email) === email) throw new ErrorCuenta(400, 'Ese ya es tu correo.')
  if (await emailEnUso(email, user_id) || await emailPendienteDeOtro(email, user_id)) {
    throw new ErrorCuenta(409, 'Ese correo ya está asociado a otra cuenta.')
  }
  if (await muyPronto(user_id, 'correo')) throw new ErrorCuenta(429, 'Espera un minuto antes de pedir otro correo.')
  await query(`UPDATE ${TT} SET usado_at = now() WHERE user_id = $1 AND tipo = 'correo' AND usado_at IS NULL`, [user_id])
  await crearYEnviar('correo', { user_id, user_name: rows[0].user_name, email, idioma: rows[0].idioma })
  return { email_pendiente: email }
}

const cambiarPassword = async (user_id, { actual, nueva }) => {
  if (!esPassword(nueva)) throw new ErrorCuenta(400, 'La contraseña nueva debe tener al menos 8 caracteres.')
  await verificarPassword(user_id, actual)
  const hash = await bcrypt.hash(nueva, SALT_ROUNDS)
  await query(`UPDATE ${TU} SET user_password = $1, updated_at = now() WHERE user_id = $2`, [hash, user_id])
}

module.exports = { registrar, confirmar, olvide, restablecer, miCuenta, pedirCambioCorreo, cambiarPassword, cambiarIdioma, limpiarRegistrosVencidos }
