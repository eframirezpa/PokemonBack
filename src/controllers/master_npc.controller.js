const svc = require('../services/master_npc.service')

// GET /api/master/npc → los NPC del máster
const getAll = async (req, res, next) => {
  try {
    res.json(await svc.findByMaster(req.user.user_id))
  } catch (e) { next(e) }
}

// GET /api/master/npc/tipos → las plantillas (npc_monster) con su rango de niveles
const getTipos = async (req, res, next) => {
  try {
    res.json(await svc.tipos())
  } catch (e) { next(e) }
}

const errorDeNivel = (rango) => `Ese tipo de NPC va del nivel ${rango.min} al ${rango.max}`

// GET /api/master/npc/sugerencia                          → apodo y cara al azar
// GET /api/master/npc/sugerencia?id_npc_monster=2&level=7 → además vida tirada y ficha de la plantilla
const getSugerencia = async (req, res, next) => {
  try {
    const r = await svc.sugerencia({ id_npc_monster: req.query.id_npc_monster, level: req.query.level })
    if (!r) return res.status(404).json({ error: 'Ese tipo de NPC no existe' })
    if (r.error === 'nivel') return res.status(400).json({ error: errorDeNivel(r.rango) })
    res.json(r)
  } catch (e) { next(e) }
}

// GET /api/master/npc/:idnpc → la ficha completa (plantilla, stats, skills, feats)
const getById = async (req, res, next) => {
  try {
    const npc = await svc.findById(req.params.idnpc, req.user.user_id)
    if (!npc) return res.status(404).json({ error: 'NPC no encontrado' })
    res.json(npc)
  } catch (e) { next(e) }
}

// POST /api/master/npc
//   { id_npc_monster, level, apodo, avatar, hp, ac, prof, initiative, speed, notas,
//     stats: { str… }, saves: { str: bool… }, skills: [{ id_skill, pref, expert, bonus }],
//     feats: [{ feat_id, bonos: [{ type, llave, value }] }] }
const create = async (req, res, next) => {
  try {
    const d = req.body || {}
    if (!String(d.apodo || '').trim()) return res.status(400).json({ error: 'El apodo es obligatorio' })
    const r = await svc.create(req.user.user_id, d)
    if (r.error === 'tipo')  return res.status(400).json({ error: 'Elige un tipo de NPC válido' })
    if (r.error === 'nivel') return res.status(400).json({ error: errorDeNivel(r.rango) })
    res.status(201).json(r.npc)
  } catch (e) { next(e) }
}

// PATCH /api/master/npc/:idnpc → lo mismo que al crear, menos tipo y nivel
const update = async (req, res, next) => {
  try {
    const d = req.body || {}
    if (!String(d.apodo || '').trim()) return res.status(400).json({ error: 'El apodo es obligatorio' })
    const npc = await svc.update(req.params.idnpc, req.user.user_id, d)
    if (!npc) return res.status(404).json({ error: 'NPC no encontrado' })
    res.json(npc)
  } catch (e) { next(e) }
}

// PATCH /api/master/npc/:idnpc/combate  { current_hp } → la vida que le queda
const updateCombate = async (req, res, next) => {
  try {
    const npc = await svc.setCombate(req.params.idnpc, req.body.current_hp)
    if (!npc) return res.status(404).json({ error: 'NPC no encontrado' })
    res.json(npc)
  } catch (e) { next(e) }
}

// DELETE /api/master/npc/:idnpc
const remove = async (req, res, next) => {
  try {
    const ok = await svc.remove(req.params.idnpc, req.user.user_id)
    if (!ok) return res.status(404).json({ error: 'NPC no encontrado' })
    res.json({ ok: true })
  } catch (e) { next(e) }
}

module.exports = { getAll, getTipos, getSugerencia, getById, create, update, updateCombate, remove }
