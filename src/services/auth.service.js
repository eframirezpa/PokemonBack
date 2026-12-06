const bcrypt    = require('bcrypt')
const jwt       = require('jsonwebtoken')
const usuariosSvc = require('./usuarios.service')

const { JWT_SECRET, JWT_EXPIRES } = require('../config/jwt')

// Normaliza cualquier ruta de avatar a /avatars/<archivo>.png
const toAvatarUrl = (path) => {
  if (!path) return null
  const filename = String(path).replace(/\\/g, '/').split('/').pop()
  return `/avatars/${filename}`
}

// Se entra con el usuario o con el correo confirmado. Una cuenta registrada
// que aún no confirmó su correo no entra: { inactivo: true }.
const login = async ({ user_name, user_password }) => {
  const user = await usuariosSvc.findByUsername(user_name)
    || (String(user_name).includes('@') ? await usuariosSvc.findByEmail(user_name) : null)
  if (!user) return null

  const match = await bcrypt.compare(user_password, user.user_password)
  if (!match) return null
  if (user.user_activo === false) return { inactivo: true }

  const payload = {
    user_id:   user.user_id,
    user_name: user.user_name,
    role:      user.role_name,
  }
  const token = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES })
  return { token, user: { ...payload, avatar_id: user.avatar_id || null, avatar_face_url: toAvatarUrl(user.avatar_sprite_face), idioma: user.idioma || 'es' } }
}

module.exports = { login }
