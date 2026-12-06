const svc = require('../services/personaje_pokemon_feat.service')
const { query } = require('../config/db')
const { creditosFeat, gastarCredito } = require('../lib/feat_evolucion')

// GET /api/personaje/:id/pokemon/:idpp/feats → feats del Pokémon del entrenador
const getFeats = async (req, res, next) => {
  try {
    res.json(await svc.findByPokemon(req.params.idpp))
  } catch (e) { next(e) }
}

// POST /api/personaje/:id/pokemon/:idpp/feats  { feat_id, bonos } → agrega un feat con sus bonos
const addFeat = async (req, res, next) => {
  try {
    const feat_id = Number(req.body.feat_id)
    if (!feat_id) return res.status(400).json({ error: 'feat_id requerido' })
    // Feat de Evolution Expert (Researcher nv 9): gasta el crédito que dejó la evolución
    const credito = !!req.body.credito_ruta
    if (credito && !(await creditosFeat(Number(req.params.id), Number(req.params.idpp)))) {
      return res.status(409).json({ error: 'Este Pokémon no tiene un feat de evolución pendiente' })
    }
    const result = await svc.addFeat(req.params.idpp, feat_id, req.body.bonos)
    if (credito && !result.error) await gastarCredito(query, Number(req.params.id), Number(req.params.idpp))
    if (result.error === 'notfound')     return res.status(404).json({ error: 'Pokémon no encontrado' })
    if (result.error === 'featnotfound') return res.status(404).json({ error: 'Feat no encontrado' })
    if (result.error === 'duplicate')    return res.status(409).json({ error: 'El Pokémon ya tiene ese rasgo' })
    res.status(201).json(result)
  } catch (e) { next(e) }
}

// DELETE /api/personaje/:id/pokemon/:idpp/feats/:idfeat → elimina un feat del Pokémon
const removeFeat = async (req, res, next) => {
  try {
    const ok = await svc.removeFeat(req.params.idpp, req.params.idfeat)
    if (!ok) return res.status(404).json({ error: 'Rasgo no encontrado' })
    res.json({ ok: true })
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/pokemon/:idpp/feats/:idfeat/available  { is_available }
const setFeatAvailable = async (req, res, next) => {
  try {
    const ok = await svc.setFeatAvailable(req.params.idpp, req.params.idfeat, !!req.body.is_available)
    if (!ok) return res.status(404).json({ error: 'Rasgo no encontrado' })
    res.json({ ok: true })
  } catch (e) { next(e) }
}

module.exports = { getFeats, addFeat, removeFeat, setFeatAvailable }
