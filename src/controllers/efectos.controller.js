const svc = require('../services/efectos.service')

// GET /api/partida/:id/efectos → los lee toda la mesa
const listar = async (req, res, next) => {
  try { res.json(await svc.listar(req.params.id)) } catch (e) { next(e) }
}

// POST /api/partida/:id/efectos  { nombre, descripcion, objetivo_clave, objetivo_nombre, origen_nombre, rondas }
const crear = async (req, res, next) => {
  try {
    const r = await svc.crear(req.params.id, req.user.user_id, req.body || {})
    if (r.error === 'datos') return res.status(400).json({ error: 'Faltan el nombre o el objetivo del efecto' })
    if (r.error === 'tope') return res.status(409).json({ error: 'Hay demasiados efectos activos: quita alguno' })
    res.status(201).json(r.efecto)
  } catch (e) { next(e) }
}

// DELETE /api/partida/:id/efectos/:idefecto → quien lo puso o el DM
const quitar = async (req, res, next) => {
  try {
    const ok = await svc.quitar(req.params.id, req.params.idefecto, req.user.user_id, !!req.partidaAcceso?.dueno)
    if (!ok) return res.status(404).json({ error: 'Ese efecto no existe o no lo pusiste tú' })
    res.status(204).end()
  } catch (e) { next(e) }
}

module.exports = { listar, crear, quitar }
