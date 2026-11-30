const router = require('express').Router()
const ctrl   = require('../controllers/personaje_details.controller')
const { authenticate } = require('../middleware/auth.middleware')
const { porPersonaje } = require('../middleware/acceso.middleware')
const { personajeDeDetalle } = require('../services/acceso.service')
const permiso = porPersonaje({ deFila: personajeDeDetalle, leerMesa: true })

router.get('/',       authenticate, permiso, ctrl.getAll)
router.get('/:id',    authenticate, permiso, ctrl.getById)
router.post('/',      authenticate, permiso, ctrl.create)
router.put('/:id',    authenticate, permiso, ctrl.update)
router.delete('/:id', authenticate, permiso, ctrl.remove)

module.exports = router
