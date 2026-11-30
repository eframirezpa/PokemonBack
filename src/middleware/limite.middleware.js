// Límite de intentos para las rutas públicas (login, registro, olvidé mi
// contraseña). La cuenta se guarda en la tabla limite_intento para que la
// compartan todas las instancias. Si la base de datos falla, se sigue con una
// cuenta en memoria: un freno peor es mejor que dejar la ruta sin freno o
// tumbarla.
const { query, SCHEMA } = require('../config/db')
const T = `"${SCHEMA}"."limite_intento"`

const memoria = new Map()
const enMemoria = (clave, max, ventanaMs) => {
  const ahora = Date.now()
  const lista = (memoria.get(clave) || []).filter(t => ahora - t < ventanaMs)
  memoria.set(clave, lista)
  if (memoria.size > 5000) memoria.clear()
  return { lleno: lista.length >= max, anotar: () => lista.push(ahora) }
}

const ipDe = (req) => String(req.ip || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'sin-ip'

/** ¿Cuántos intentos lleva esa clave dentro de la ventana? */
const contar = async (clave, ventanaMs) => {
  const { rows } = await query(
    `SELECT count(*)::int AS n FROM ${T} WHERE clave = $1 AND momento > now() - ($2 || ' milliseconds')::interval`,
    [clave, String(ventanaMs)])
  return rows[0].n
}
const anotar = async (clave) => {
  await query(`INSERT INTO ${T} (clave) VALUES ($1)`, [clave])
  // Limpieza ocasional: nada dura más de un día
  if (Math.random() < 0.02) await query(`DELETE FROM ${T} WHERE momento < now() - interval '1 day'`)
}
const olvidar = async (clave) => { await query(`DELETE FROM ${T} WHERE clave = $1`, [clave]) }

const DEMASIADOS = { error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.' }

/** Cuenta cada petición por IP (registro, olvidé mi contraseña). */
const limitePorIp = ({ nombre = 'ip', max, ventanaMs }) => async (req, res, next) => {
  const clave = `${nombre}:${ipDe(req)}`
  try {
    if (await contar(clave, ventanaMs) >= max) return res.status(429).json(DEMASIADOS)
    await anotar(clave)
  } catch {
    const m = enMemoria(clave, max, ventanaMs)
    if (m.lleno) return res.status(429).json(DEMASIADOS)
    m.anotar()
  }
  next()
}

/**
 * Login: solo cuentan los intentos FALLIDOS, por IP y por usuario. El
 * controlador llama a req.intentoFallido() o req.intentoBueno().
 */
const limiteLogin = ({ maxIp = 30, maxUsuario = 8, ventanaMs = 15 * 60 * 1000 } = {}) => async (req, res, next) => {
  const usuario = String(req.body?.user_name || '').trim().toLowerCase().slice(0, 254)
  const claves = [[`login-ip:${ipDe(req)}`, maxIp]]
  if (usuario) claves.push([`login-u:${usuario}`, maxUsuario])
  let conBd = true
  try {
    for (const [clave, max] of claves) {
      if (await contar(clave, ventanaMs) >= max) return res.status(429).json(DEMASIADOS)
    }
  } catch {
    conBd = false
    for (const [clave, max] of claves) {
      if (enMemoria(clave, max, ventanaMs).lleno) return res.status(429).json(DEMASIADOS)
    }
  }
  req.intentoFallido = async () => {
    for (const [clave, max] of claves) {
      try { if (conBd) await anotar(clave); else enMemoria(clave, max, ventanaMs).anotar() }
      catch { enMemoria(clave, max, ventanaMs).anotar() }
    }
  }
  // Al entrar bien se le perdona lo anterior al usuario (no a la IP)
  req.intentoBueno = async () => {
    if (!usuario) return
    try { await olvidar(`login-u:${usuario}`) } catch { memoria.delete(`login-u:${usuario}`) }
  }
  next()
}

module.exports = { limitePorIp, limiteLogin }
