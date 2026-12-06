const router = require('express').Router()
const ctrl   = require('../controllers/auth.controller')
const { authenticate } = require('../middleware/auth.middleware')
const { limitePorIp, limiteLogin } = require('../middleware/limite.middleware')

const limiteCorreos = limitePorIp({ nombre: 'correo', max: 5, ventanaMs: 15 * 60 * 1000 })

router.post('/login', limiteLogin(), ctrl.login)

// Cuenta con correo (lib/cuenta.js, services/cuenta.service.js)
router.post('/registro',    limiteCorreos, ctrl.registro)
router.post('/confirmar',   ctrl.confirmar)
router.post('/olvide',      limiteCorreos, ctrl.olvide)
router.post('/restablecer', ctrl.restablecer)
router.get('/cuenta',            authenticate, ctrl.miCuenta)
router.post('/cuenta/correo',    authenticate, ctrl.cambiarCorreo)
router.post('/cuenta/password',  authenticate, ctrl.cambiarPassword)
router.put('/cuenta/idioma',     authenticate, ctrl.cambiarIdioma)

router.get('/me', authenticate, (req, res) => {
  res.json(req.user)
})

module.exports = router
