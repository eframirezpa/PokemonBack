const router = require('express').Router()
const ctrl   = require('../controllers/master_pokemon.controller')
const featCtrl = require('../controllers/master_pokemon_feat.controller')
const { authenticate, requireRole } = require('../middleware/auth.middleware')
const acceso = require('../middleware/acceso.middleware')
const master = requireRole('master')

// Escribir, solo el máster dueño. Leer el detalle, también quien lo tiene
// invocado en su mesa (los jugadores rehidratan el campo con él).
router.use('/:idmp', authenticate, acceso.masterPokemon)

// Pokémon del master autenticado (id_master = req.user.user_id)
router.get('/',                    authenticate, master, ctrl.getPokemon)
router.post('/',                   authenticate, master, ctrl.addPokemon)
router.get('/level-preview',       authenticate, master, ctrl.getLevelPreview)
router.get('/:idmp',               authenticate, ctrl.getPokemonDetail)
router.patch('/:idmp',             authenticate, ctrl.updatePokemon)
router.patch('/:idmp/combate',     authenticate, ctrl.updatePokemonCombate)
router.patch('/:idmp/en-equipo',   authenticate, ctrl.updatePokemonEnEquipo)
router.patch('/:idmp/en-juego',    authenticate, ctrl.updatePokemonEnJuego)
router.patch('/:idmp/salvaje',     authenticate, ctrl.updatePokemonSalvaje)
router.delete('/:idmp',            authenticate, ctrl.removePokemon)
router.post('/:idmp/transfer',     authenticate, ctrl.transferPokemon)

// Feats del Pokémon del master
router.get('/:idmp/feats',                     authenticate, featCtrl.getFeats)
router.post('/:idmp/feats',                    authenticate, featCtrl.addFeat)
router.delete('/:idmp/feats/:idfeat',          authenticate, featCtrl.removeFeat)
router.patch('/:idmp/feats/:idfeat/available', authenticate, featCtrl.setFeatAvailable)

module.exports = router
