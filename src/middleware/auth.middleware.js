const jwt = require('jsonwebtoken')
const { JWT_SECRET } = require('../config/jwt')
const { rolVigente } = require('../services/acceso.service')

const authenticate = (req, res, next) => {
  if (req.user) return next()   // ya pasó por aquí (router.use + la ruta)
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token requerido' })
  }
  try {
    req.user = jwt.verify(header.slice(7), JWT_SECRET)
    next()
  } catch {
    res.status(401).json({ error: 'Token inválido o expirado' })
  }
}

// El rol viaja en el token y este dura horas: para lo que exige un rol se
// vuelve a leer de la base de datos, así un cambio de rol o una cuenta
// borrada o desactivada dejan de valer en el acto.
const requireRole = (...roles) => async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Token requerido' })
    if (req.rolComprobado === undefined) req.rolComprobado = await rolVigente(req.user.user_id)
    const rol = req.rolComprobado
    if (!rol) return res.status(401).json({ error: 'Token inválido o expirado' })
    if (!roles.includes(rol)) return res.status(403).json({ error: 'Sin permisos suficientes' })
    req.user.role = rol
    next()
  } catch (e) { next(e) }
}

module.exports = { authenticate, requireRole }
