require('dotenv').config()
const path    = require('path')
const express = require('express')
const cors    = require('cors')
const helmet  = require('helmet')

const authRoutes             = require('./routes/auth.routes')
const rolesRoutes            = require('./routes/roles.routes')
const usuariosRoutes         = require('./routes/usuarios.routes')
const pokemonRoutes          = require('./routes/pokemon.routes')
const movesRoutes            = require('./routes/moves.routes')
const abilitiesRoutes        = require('./routes/abilities.routes')
const itemsRoutes            = require('./routes/items.routes')
const tmRoutes               = require('./routes/tm.routes')
const evolutionRoutes        = require('./routes/evolution.routes')
const typesRoutes            = require('./routes/types.routes')
const armorTypesRoutes       = require('./routes/armor_types.routes')
const backgroundsRoutes      = require('./routes/backgrounds.routes')
const bondsRoutes            = require('./routes/bonds.routes')
const featsRoutes            = require('./routes/feats.routes')
const naturesRoutes          = require('./routes/natures.routes')
const originsRoutes          = require('./routes/origins.routes')
const specializationsRoutes  = require('./routes/specializations.routes')
const weaponPropertiesRoutes = require('./routes/weapon_properties.routes')
const weaponTypesRoutes      = require('./routes/weapon_types.routes')
const partidaRoutes          = require('./routes/partida.routes')
const avatarRoutes           = require('./routes/avatar.routes')
const personajeRoutes        = require('./routes/personaje.routes')
const masterPokemonRoutes    = require('./routes/master_pokemon.routes')
const masterNpcRoutes        = require('./routes/master_npc.routes')
const pokemonLevelsRoutes    = require('./routes/pokemon_levels.routes')
const pokemonExpLevelsRoutes = require('./routes/pokemon_experience_levels.routes')
const featsBonusRoutes       = require('./routes/feats_bonus.routes')
const skillsRoutes           = require('./routes/skills.routes')
const personajeDetailsRoutes = require('./routes/personaje_details.routes')
const notasRoutes            = require('./routes/notas.routes')
const trainerLevelsRoutes    = require('./routes/trainer_levels.routes')
const trainerLevelReqRoutes  = require('./routes/trainer_pokemon_level_requirements.routes')
const pathsRoutes            = require('./routes/paths.routes')

const app = express()

// Detrás del proxy de Vercel la IP real viene en X-Forwarded-For
app.set('trust proxy', 1)
app.disable('x-powered-by')

// En producción solo se acepta el front declarado en CORS_ORIGIN (varios,
// separados por coma). Sin la variable, en producción no se abre a nadie; en
// local se deja abierto para el front de Vite y los celulares de la LAN.
const enProduccion = !!process.env.VERCEL || process.env.NODE_ENV === 'production'
const origenes = (process.env.CORS_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean)
if (enProduccion && !origenes.length) {
  console.error('CORS_ORIGIN no está definida: el navegador rechazará las llamadas del front.')
}
app.use(cors({ origin: origenes.length ? origenes : !enProduccion }))
// Cabeceras de seguridad. Las imágenes (sprites, avatares) se sirven a otro
// origen (el front), por eso la política de recursos es cross-origin.
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }))
// Idioma de la petición (Accept-Language): req.idioma = 'es' | 'en'. Va antes
// de express.json para que también el error de JSON inválido salga traducido.
app.use(require('./lib/idioma').conIdioma)
// { error } de las respuestas en el idioma de la petición, con su code
app.use(require('./lib/errores').conErroresTraducidos)
// Textos del catálogo traducidos (`tr`) en las respuestas de los GET
app.use(require('./lib/traduccion').conTraducciones)
app.use(express.json({ limit: '200kb' }))
app.use(express.static(path.join(__dirname, '../public')))

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})


// Rutas
app.use('/api/auth',              authRoutes)
app.use('/api/roles',             rolesRoutes)
app.use('/api/usuarios',          usuariosRoutes)
app.use('/api/pokemon',           pokemonRoutes)
app.use('/api/moves',             movesRoutes)
app.use('/api/abilities',         abilitiesRoutes)
app.use('/api/items',             itemsRoutes)
app.use('/api/tm',                tmRoutes)
app.use('/api/evolution',         evolutionRoutes)
app.use('/api/types',             typesRoutes)
app.use('/api/armor-types',       armorTypesRoutes)
app.use('/api/backgrounds',       backgroundsRoutes)
app.use('/api/bonds',             bondsRoutes)
app.use('/api/feats',             featsRoutes)
app.use('/api/natures',           naturesRoutes)
app.use('/api/origins',           originsRoutes)
app.use('/api/specializations',   specializationsRoutes)
app.use('/api/weapon-properties', weaponPropertiesRoutes)
app.use('/api/weapon-types',      weaponTypesRoutes)
app.use('/api/partida',           partidaRoutes)
app.use('/api/avatar',            avatarRoutes)
app.use('/api/personaje',         personajeRoutes)
app.use('/api/master/pokemon',    masterPokemonRoutes)
app.use('/api/master/npc',        masterNpcRoutes)
app.use('/api/pokemon-levels',    pokemonLevelsRoutes)
app.use('/api/pokemon-experience-levels', pokemonExpLevelsRoutes)
app.use('/api/feats-bonus',       featsBonusRoutes)
app.use('/api/skills',            skillsRoutes)
app.use('/api/personaje-details', personajeDetailsRoutes)
app.use('/api/notas',             notasRoutes)
app.use('/api/trainer-levels',    trainerLevelsRoutes)
app.use('/api/trainer-level-requirements', trainerLevelReqRoutes)
app.use('/api/paths',             pathsRoutes)

// 404
app.use((_req, res) => {
  res.status(404).json({ error: 'Endpoint no encontrado' })
})

// Error handler global
app.use((err, _req, res, _next) => {
  // Errores con código propio (JSON mal formado, archivo demasiado grande...)
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' })
  if (err.type === 'entity.too.large' || err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'El archivo o el contenido es demasiado grande' })
  }
  if (err.code === 'TIPO_ARCHIVO') return res.status(400).json({ error: err.message })
  // El detalle (mensajes de SQL incluidos) se queda en el log del servidor
  console.error('GLOBAL ERROR:', err.message, err.code, err.stack)
  res.status(500).json({ error: 'Error interno del servidor' })
})

module.exports = app
