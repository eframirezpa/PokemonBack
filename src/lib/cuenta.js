// Reglas de la cuenta (sin base de datos): validaciones y tokens.
const crypto = require('crypto')

const HORA = 60 * 60 * 1000
const VIGENCIA = { registro: 24 * HORA, correo: 24 * HORA, reset: HORA }
// Entre dos correos del mismo tipo al mismo usuario
const ESPERA_MS = 60 * 1000

// Error con código HTTP: el controlador lo responde tal cual
class ErrorCuenta extends Error {
  constructor(status, mensaje) { super(mensaje); this.status = status }
}

const normalizarEmail = (e) => String(e || '').trim().toLowerCase()
const esEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizarEmail(e)) && normalizarEmail(e).length <= 254
const esUsuario = (u) => /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,28}[\p{L}\p{N}]$/u.test(String(u || '').trim())
const esPassword = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 72

const validarRegistro = ({ user_name, user_email, user_password }) => {
  if (!esUsuario(user_name)) throw new ErrorCuenta(400, 'El usuario debe tener entre 3 y 30 caracteres: letras, números, espacios, punto, guion o guion bajo.')
  if (!esEmail(user_email)) throw new ErrorCuenta(400, 'Escribe un correo válido.')
  if (!esPassword(user_password)) throw new ErrorCuenta(400, 'La contraseña debe tener al menos 8 caracteres.')
}

// Token para el enlace (va en el correo) y su hash (va a la base de datos)
const nuevoToken = () => crypto.randomBytes(32).toString('base64url')
const hashToken = (t) => crypto.createHash('sha256').update(String(t || '')).digest('hex')

const expiraEn = (tipo, ahora = Date.now()) => new Date(ahora + VIGENCIA[tipo])

module.exports = {
  VIGENCIA, ESPERA_MS, ErrorCuenta,
  normalizarEmail, esEmail, esUsuario, esPassword, validarRegistro,
  nuevoToken, hashToken, expiraEn,
}
