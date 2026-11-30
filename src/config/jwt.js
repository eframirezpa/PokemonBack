// El secreto con el que se firman las sesiones. Sin él no se arranca: antes
// se caía a un valor fijo y cualquiera podía fabricarse un token de máster.
require('dotenv').config()
const JWT_SECRET = process.env.JWT_SECRET
if (!JWT_SECRET || JWT_SECRET === 'changeme') {
  throw new Error('Falta JWT_SECRET. Defínela en back/.env o en las variables de Vercel.')
}
const JWT_EXPIRES = process.env.JWT_EXPIRES || '8h'
module.exports = { JWT_SECRET, JWT_EXPIRES }
