// Efectos con duración de la mesa (recordatorios): ver migrations/0017.
const { query, SCHEMA } = require('../config/db')
const { caducidad, caducado } = require('../lib/efectos')
const T  = `"${SCHEMA}"."partida_efecto"`
const TP = `"${SCHEMA}"."partida"`

const MAX_POR_PARTIDA = 80
const recortar = (v, n) => { const s = String(v ?? '').trim(); return s ? s.slice(0, n) : null }

const TMOV = `"${SCHEMA}"."moves"`

// Si el efecto es el de un movimiento (mismo nombre y su descripción), viaja también `movimiento` con
// su id y su texto: con eso la API le agrega la traducción (lib/traduccion.js) y cada quien lo lee en su idioma.
const listar = async (id_partida) => {
  const { rows } = await query(
    `SELECT e.*, m.move_id AS _move_id, m.move_description AS _move_description
       FROM ${T} e
       LEFT JOIN LATERAL (
         SELECT move_id, move_description FROM ${TMOV}
          WHERE lower(move_name) = lower(e.efecto_nombre) AND e.efecto_descripcion IS NOT NULL
          ORDER BY move_id LIMIT 1) m ON true
      WHERE e.id_partida = $1 ORDER BY e.id_efecto`, [id_partida])
  return rows.map(({ _move_id, _move_description, ...e }) => ({
    ...e, movimiento: _move_id != null ? { move_id: _move_id, move_description: _move_description } : null,
  }))
}

/** Crea un efecto. La caducidad sale de la iniciativa de ese momento. */
const crear = async (id_partida, user_id, { nombre, descripcion, objetivo_clave, objetivo_nombre, origen_nombre, rondas }) => {
  const n = recortar(nombre, 80)
  const clave = recortar(objetivo_clave, 60)
  if (!n || !clave) return { error: 'datos' }
  const { rows: cnt } = await query(`SELECT count(*)::int AS n FROM ${T} WHERE id_partida = $1`, [id_partida])
  if (cnt[0].n >= MAX_POR_PARTIDA) return { error: 'tope' }
  const { rows: part } = await query(`SELECT iniciativa FROM ${TP} WHERE id_partida = $1`, [id_partida])
  const r = Number.isFinite(Number(rondas)) && Number(rondas) > 0 ? Math.floor(Number(rondas)) : null
  const cad = caducidad(part[0]?.iniciativa, r)
  // El mismo efecto sobre el mismo objetivo se renueva, no se duplica
  await query(`DELETE FROM ${T} WHERE id_partida = $1 AND objetivo_clave = $2 AND lower(efecto_nombre) = lower($3)`, [id_partida, clave, n])
  const { rows } = await query(
    `INSERT INTO ${T} (id_partida, efecto_nombre, efecto_descripcion, objetivo_clave, objetivo_nombre, origen_nombre,
                       rondas, ronda_fin, turno_origen, creado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    [id_partida, n, recortar(descripcion, 2000), clave, recortar(objetivo_nombre, 80), recortar(origen_nombre, 80),
      r, cad.ronda_fin, cad.turno_origen, user_id])
  return { efecto: rows[0] }
}

/** Lo quita quien lo puso o el DM de la partida. */
const quitar = async (id_partida, id_efecto, user_id, esDm) => {
  const { rowCount } = await query(
    `DELETE FROM ${T} WHERE id_efecto = $1 AND id_partida = $2 AND ($4 OR creado_por = $3)`,
    [id_efecto, id_partida, user_id, !!esDm])
  return rowCount > 0
}

/** Al pasar de turno: fuera los que ya caducaron. Devuelve cuántos. */
const caducar = async (id_partida, ronda, turno) => {
  const filas = await listar(id_partida)
  const fuera = filas.filter(e => caducado(e, ronda, turno)).map(e => e.id_efecto)
  if (!fuera.length) return 0
  await query(`DELETE FROM ${T} WHERE id_efecto = ANY($1::int[])`, [fuera])
  return fuera.length
}

/** Al terminar el combate: fuera los que llevaban cuenta de rondas. */
const limpiarDeCombate = async (id_partida) => {
  await query(`DELETE FROM ${T} WHERE id_partida = $1 AND ronda_fin IS NOT NULL`, [id_partida])
}

module.exports = { listar, crear, quitar, caducar, limpiarDeCombate }
