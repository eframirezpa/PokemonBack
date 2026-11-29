const router = require('express').Router()
const ctrl   = require('../controllers/feats_bonus.controller')
const { authenticate, requireRole } = require('../middleware/auth.middleware')

// Lectura pública: el catálogo de feats se muestra sin iniciar sesión.
router.get('/',            ctrl.getAll)
router.get('/feat/:featId', ctrl.getByFeat)
router.get('/:id',         ctrl.getById)

// Escritura: solo el máster (antes estaban abiertas a cualquiera).
const master = [authenticate, requireRole('master')]
router.post('/',      ...master, ctrl.create)
router.put('/:id',    ...master, ctrl.update)
router.delete('/:id', ...master, ctrl.remove)

module.exports = router
