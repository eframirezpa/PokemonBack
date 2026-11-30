// Permisos por recurso. Van DESPUÉS de `authenticate` (necesitan req.user).
//   leer     → cualquiera de la partida
//   escribir → el dueño del personaje o el DM de esa partida
const acceso = require('../services/acceso.service')

const NO = { error: 'No tienes permiso para esto' }
const esLectura = (req) => req.method === 'GET' || req.method === 'HEAD'

/**
 * Para `router.use('/:id', ...)` de /api/personaje. Los segmentos que no son
 * un número (/party) no son un personaje: pasan de largo.
 */
const personaje = async (req, res, next) => {
  try {
    if (!acceso.esId(req.params.id)) return next()
    const a = await acceso.dePersonaje(req.params.id, req.user)
    if (!a) return res.status(404).json({ error: 'Personaje no encontrado' })
    const puede = esLectura(req) ? a.miembro : (a.dueno || a.dm)
    if (!puede) return res.status(403).json(NO)
    req.acceso = a
    next()
  } catch (e) { next(e) }
}

/** El :idpp de la ruta tiene que ser un Pokémon de ese :id. */
const pokemonDelPersonaje = async (req, res, next) => {
  try {
    if (!acceso.esId(req.params.idpp)) return next()
    if (!(await acceso.pokemonEsDe(req.params.idpp, req.params.id))) {
      return res.status(404).json({ error: 'Pokémon no encontrado' })
    }
    next()
  } catch (e) { next(e) }
}

/** Solo el DM de la partida del personaje (va después de `personaje`). */
const soloDm = (req, res, next) => {
  if (!req.acceso?.dm) return res.status(403).json({ error: 'Solo el máster de la partida' })
  next()
}

/** Para `router.use('/:id', ...)` de /api/partida: hay que estar en la partida. */
const partida = async (req, res, next) => {
  try {
    if (!acceso.esId(req.params.id)) return next()
    const a = await acceso.dePartida(req.params.id, req.user)
    if (!a) return res.status(404).json({ error: 'Partida no encontrada' })
    if (!a.miembro) return res.status(403).json(NO)
    req.partidaAcceso = a
    next()
  } catch (e) { next(e) }
}

/** En las rutas del máster con :id, la partida tiene que ser suya. */
const duenoPartida = (req, res, next) => {
  if (req.params.id !== undefined && !req.partidaAcceso?.dueno) {
    return res.status(403).json({ error: 'Esa partida no es tuya' })
  }
  next()
}

/**
 * Notas y detalles: se identifican por `id_personaje` (query o body) o por el
 * id de la fila. `leerMesa` deja leer a toda la partida; escribir, dueño o DM.
 */
const porPersonaje = ({ deFila, leerMesa = false }) => async (req, res, next) => {
  try {
    let idPersonaje = req.query.id_personaje ?? req.body?.id_personaje
    if (req.params.id !== undefined) idPersonaje = await deFila(req.params.id)
    if (idPersonaje == null) return req.params.id !== undefined
      ? res.status(404).json({ error: 'No encontrado' })
      : res.status(400).json({ error: 'id_personaje requerido' })
    const a = await acceso.dePersonaje(idPersonaje, req.user)
    if (!a) return res.status(404).json({ error: 'Personaje no encontrado' })
    const puede = (leerMesa && esLectura(req)) ? a.miembro : (a.dueno || a.dm)
    if (!puede) return res.status(403).json(NO)
    next()
  } catch (e) { next(e) }
}

/** Pokémon del máster: escribir solo su dueño; leer, también quien lo tiene en su mesa. */
const masterPokemon = async (req, res, next) => {
  try {
    if (!acceso.esId(req.params.idmp)) return next()
    const a = await acceso.deMasterPokemon(req.params.idmp, req.user)
    if (a === 'dueno' || (a === 'mesa' && esLectura(req))) return next()
    res.status(a ? 403 : 404).json(a ? NO : { error: 'Pokémon no encontrado' })
  } catch (e) { next(e) }
}

const masterNpc = async (req, res, next) => {
  try {
    if (!acceso.esId(req.params.idnpc)) return next()
    if (await acceso.masterNpcEsDe(req.params.idnpc, req.user.user_id)) return next()
    res.status(404).json({ error: 'NPC no encontrado' })
  } catch (e) { next(e) }
}

module.exports = {
  personaje, pokemonDelPersonaje, soloDm, partida, duenoPartida, porPersonaje, masterPokemon, masterNpc,
}
