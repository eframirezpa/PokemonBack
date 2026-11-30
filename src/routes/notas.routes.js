const router = require('express').Router()
const ctrl   = require('../controllers/notas.controller')
const { authenticate } = require('../middleware/auth.middleware')
const { porPersonaje } = require('../middleware/acceso.middleware')
const { personajeDeNota } = require('../services/acceso.service')
const permiso = porPersonaje({ deFila: personajeDeNota, leerMesa: false })

router.get('/',       authenticate, permiso, ctrl.getAll)
router.get('/:id',    authenticate, permiso, ctrl.getById)
router.post('/',      authenticate, permiso, ctrl.create)
router.patch('/:id',  authenticate, permiso, ctrl.update)
router.delete('/:id', authenticate, permiso, ctrl.remove)

module.exports = router
