// Mapas de combate. Se monta bajo /api/partida/:id, DESPUÉS de
// `authenticate` y `acceso.partida` (ver partida.routes.js): aquí ya se sabe
// que quien pide está en la partida.
//
// soloEncendido va en cada ruta y no como router.use: así el resto de
// /api/partida/:id no paga una consulta más por petición.
const router = require('express').Router({ mergeParams: true })
const multer = require('multer')
const ctrl   = require('../controllers/mapa.controller')

// Solo se usa sin Storage (desarrollo local); en producción el mapa sube
// directo desde el navegador y nunca pasa por aquí.
const imagen = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 40 * 1024 * 1024, files: 1 },
}).single('imagen')

const on = ctrl.soloEncendido
const dm = [ctrl.soloEncendido, ctrl.soloDm]

router.get('/mapa',           on, ctrl.getActivo)
router.put('/mapa/token',     on, ctrl.colocarToken)
router.delete('/mapa/token',  on, ctrl.quitarToken)
router.post('/mapa/token/correr', on, ctrl.correrToken)
router.post('/mapa/token/retirarse', on, ctrl.retirarToken)
router.post('/mapa/token/levantarse', on, ctrl.levantarToken)
router.post('/mapa/token/reaccion', ...dm, ctrl.reaccionToken)

router.patch('/mapa/activo',     ...dm, ctrl.setActivo)
router.put('/mapa/visible',      ...dm, ctrl.setVisible)
router.put('/mapa/capa',         ...dm, ctrl.pintarCapa)
router.put('/mapa/figuras',      ...dm, ctrl.dibujarFiguras)
router.post('/mapa/token/deshacer', ...dm, ctrl.deshacerToken)
router.get('/mapas',             ...dm, ctrl.listar)
router.post('/mapas/subida',     ...dm, ctrl.pedirSubida)
router.post('/mapas/imagen',     ...dm, imagen, ctrl.subirImagen)
router.post('/mapas',            ...dm, ctrl.crear)
router.patch('/mapas/:idmapa',   ...dm, ctrl.actualizar)
router.delete('/mapas/:idmapa',  ...dm, ctrl.borrar)

module.exports = router
