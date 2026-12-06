const svc = require('../services/auth.service')
const cuenta = require('../services/cuenta.service')

const login = async (req, res, next) => {
  try {
    const { user_name, user_password } = req.body
    if (!user_name || !user_password) {
      return res.status(400).json({ error: 'user_name y user_password son requeridos' })
    }
    const result = await svc.login({ user_name, user_password })
    if (!result) {
      await req.intentoFallido?.()
      return res.status(401).json({ error: 'Credenciales incorrectas' })
    }
    await req.intentoBueno?.()
    if (result.inactivo) return res.status(403).json({ error: 'Tu cuenta aún no está activa: abre el enlace que te llegó al correo para confirmarla.' })
    res.json(result)
  } catch (e) { next(e) }
}

// Respuesta de los errores de la cuenta (ErrorCuenta trae su código HTTP)
const conErrores = (fn) => async (req, res, next) => {
  try { await fn(req, res) } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message })
    if (e.code === '23505') return res.status(409).json({ error: 'Ese usuario o correo ya existe.' })
    next(e)
  }
}

const registro = conErrores(async (req, res) => {
  const { email } = await cuenta.registrar(req.body || {}, req.idioma)
  res.status(201).json({ ok: true, email })
})
const confirmar = conErrores(async (req, res) => {
  res.json(await cuenta.confirmar(req.body?.token))
})
const olvide = conErrores(async (req, res) => {
  await cuenta.olvide(req.body?.identificador)
  res.json({ ok: true })
})
const restablecer = conErrores(async (req, res) => {
  await cuenta.restablecer(req.body?.token, req.body?.user_password)
  res.json({ ok: true })
})
const miCuenta = conErrores(async (req, res) => {
  res.json(await cuenta.miCuenta(req.user.user_id))
})
const cambiarCorreo = conErrores(async (req, res) => {
  res.json(await cuenta.pedirCambioCorreo(req.user.user_id, req.body || {}))
})
const cambiarPassword = conErrores(async (req, res) => {
  await cuenta.cambiarPassword(req.user.user_id, req.body || {})
  res.json({ ok: true })
})
const cambiarIdioma = conErrores(async (req, res) => {
  res.json(await cuenta.cambiarIdioma(req.user.user_id, req.body || {}))
})

module.exports = { login, registro, confirmar, olvide, restablecer, miCuenta, cambiarCorreo, cambiarPassword, cambiarIdioma }
