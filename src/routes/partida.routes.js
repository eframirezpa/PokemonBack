const router  = require('express').Router()
const multer  = require('multer')
const ctrl    = require('../controllers/partida.controller')
const upCtrl  = require('../controllers/usuarios_partida.controller')
const campoCtrl = require('../controllers/master_campo.controller')
const terrenoCtrl = require('../controllers/terreno.controller')
const logCtrl = require('../controllers/partida_log.controller')
const capturaCtrl = require('../controllers/captura.controller')
const xpCtrl = require('../controllers/xp_mesa.controller')
const efectosCtrl = require('../controllers/efectos.controller')
const { authenticate, requireRole } = require('../middleware/auth.middleware')
const acceso = require('../middleware/acceso.middleware')

// Solo imágenes y hasta 4 MB cada una (Vercel corta la petición en 4,5 MB)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 3 },
  fileFilter: (_req, file, cb) => {
    if (/^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)) return cb(null, true)
    const e = new Error('Solo se aceptan imágenes PNG, JPG, WEBP o GIF'); e.code = 'TIPO_ARCHIVO'
    cb(e)
  },
})
const sprites = upload.fields([
  { name: 'sprite1', maxCount: 1 },
  { name: 'sprite2', maxCount: 1 },
  { name: 'sprite3', maxCount: 1 },
])

// Todo lo que cuelga de /:id exige estar en esa partida (o ser su máster)
router.use('/:id', authenticate, acceso.partida)

// Mapas de combate: solo responden en las partidas que los tienen encendidos
router.use('/:id', require('./mapa.routes'))

// Accesible para cualquier usuario autenticado
router.get('/mis-partidas', authenticate, ctrl.getMisPartidas)
// El pin del mapa lo LEEN todos los de la partida (jugadores y espectadores),
// por eso vive aquí arriba y no en el bloque master; escribirlo sí es cosa del
// máster y va más abajo.
router.get('/:id/mapa-pin', authenticate, ctrl.getMapaPin)
router.get('/:id/clima',    authenticate, ctrl.getClima)
router.get('/:id/captura-auto', authenticate, capturaCtrl.getCapturaAuto)
// Captura automática: la pide el entrenador que lanza; el servidor resuelve
router.post('/:id/captura',     authenticate, capturaCtrl.capturar)
// La iniciativa la lee toda la mesa, y cada quien apunta SU tirada (el
// controlador arma la clave con su propio id, nadie tira por otro).
router.get('/:id/iniciativa',            authenticate, ctrl.getIniciativa)
router.patch('/:id/iniciativa/tirada',   authenticate, ctrl.tirarIniciativa)
// Pasar turno: el máster siempre; el dueño del turno, solo hacia adelante
router.patch('/:id/iniciativa/turno',    authenticate, ctrl.avanzarTurno)
// Casillas de acción del turno: cada quien marca las suyas
router.patch('/:id/iniciativa/acciones', authenticate, ctrl.marcarAcciones)
// Efectos con duración (recordatorios): los lee y los pone cualquiera de la
// mesa; quitarlos, quien los puso o el DM
router.get('/:id/efectos',              authenticate, efectosCtrl.listar)
router.post('/:id/efectos',             authenticate, efectosCtrl.crear)
router.delete('/:id/efectos/:idefecto', authenticate, efectosCtrl.quitar)
// Intercambio de Alert / Alert Pokemon: cualquiera de los dos lados lo puede
// llamar, la validación de quién tiene el feat vive en el service.
router.patch('/:id/iniciativa/intercambio', authenticate, ctrl.intercambiarIniciativa)
// El campo (Pokémon/NPC invocados) lo lee toda la mesa; invocar/quitar/ocultar
// es cosa del máster y va en el bloque de abajo.
router.get('/:id/campo', authenticate, campoCtrl.getCampo)
// Catálogo de terrenos (lo lee el máster para el selector). Va antes de /:id.
router.get('/terrenos', authenticate, terrenoCtrl.listar)
// Registro de actividad: lo lee toda la mesa; escribir una línea también,
// porque cualquiera puede originar una (un item usado, un ataque...), no solo
// el máster.
router.get('/:id/log',  authenticate, logCtrl.getLog)
router.get('/:id/log/resumen', authenticate, logCtrl.getResumen)
router.post('/:id/log', authenticate, logCtrl.agregarLog)
// Experiencia en mesa: intervenciones (cualquier jugador, sobre su personaje)
// y las partes de cada entrenador
router.post('/:id/intervencion',          authenticate, xpCtrl.registrarIntervencion)
router.get('/:id/xp/personaje/:idp',      authenticate, xpCtrl.pendientesEntrenador)
router.post('/:id/xp/reparto/:idr/asignar', authenticate, xpCtrl.asignarReparto)
router.post('/:id/xp/personaje/:idp/guardada/:idpp', authenticate, xpCtrl.aplicarGuardada)

// Solo master
const master = [authenticate, requireRole('master'), acceso.duenoPartida]
router.get('/',                        ...master, ctrl.getByOwner)
router.get('/:id',                     ...master, ctrl.getById)
router.post('/',          ...master, sprites, ctrl.create)
router.put('/:id',        ...master, sprites, ctrl.update)
router.patch('/:id/toggle',            ...master, ctrl.toggleActivada)
router.patch('/:id/mapa-pin',          ...master, ctrl.setMapaPin)
router.patch('/:id/clima',             ...master, ctrl.setClima)
router.patch('/:id/captura-auto',      ...master, capturaCtrl.setCapturaAuto)
// Terrenos: solo los pone el máster; se leen desde la party
router.patch('/:id/terreno/personaje/:idp', ...master, terrenoCtrl.setPersonaje)
router.patch('/:id/terreno/pokemon/:idpp',  ...master, terrenoCtrl.setPokemon)
router.patch('/:id/terreno/todos',          ...master, terrenoCtrl.setTodos)
router.post('/:id/iniciativa',         ...master, ctrl.abrirIniciativa)
router.put('/:id/iniciativa',          ...master, ctrl.setIniciativa)
router.post('/:id/xp',                  ...master, xpCtrl.crearXp)
router.get('/:id/xp',                   ...master, xpCtrl.pendientesDm)
router.post('/:id/xp/:idxp/confirmar',  ...master, xpCtrl.confirmar)
router.post('/:id/xp/:idxp/manual',     ...master, xpCtrl.manual)
router.post('/:id/campo/pokemon',        ...master, campoCtrl.agregarPokemon)
router.post('/:id/campo/npc',            ...master, campoCtrl.agregarNpc)
router.patch('/:id/campo/:idcampo',      ...master, campoCtrl.actualizar)
router.delete('/:id/campo/:idcampo',     ...master, campoCtrl.quitar)

router.get('/:id/usuarios',            ...master, upCtrl.getByPartida)
router.get('/:id/usuarios/available',  ...master, upCtrl.getAvailable)
router.post('/:id/usuarios',           ...master, upCtrl.add)
router.delete('/:id/usuarios/:userId', ...master, upCtrl.remove)

module.exports = router
