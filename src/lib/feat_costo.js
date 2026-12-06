// Costo en puntos de ASI de un feat de Pokémon. Por regla cuesta 2, pero la
// ruta del entrenador puede abaratar alguno (path_bonus_type 'feat_cost', la
// llave es el feat_name_id del feat y el valor su nuevo costo):
//
//   Poké Mentor nv 5 (Retention) → Extra Move cuesta 1
//   Guru nv 9 (Body)             → Tireless cuesta 1
//
// Se lee del catálogo, filtrando por la ruta y el nivel alcanzado.
const { query, SCHEMA } = require('../config/db')

const COSTO_FEAT = 2

/** Map(feat_id → costo) de los feats que la ruta abarata */
const costosDeFeat = async (id_personaje, run = query) => {
  if (id_personaje == null) return new Map()
  const { rows } = await run(
    `SELECT f.feat_id, MIN(NULLIF(regexp_replace(pb.path_bonus_value, '[^0-9]', '', 'g'), '')::int) AS costo
       FROM "${SCHEMA}"."personaje" p
       JOIN "${SCHEMA}"."path_bonus" pb ON pb.path_id = p.personaje_path
       JOIN "${SCHEMA}"."feats" f ON lower(f.feat_name_id) = lower(pb.path_bonus_key)
      WHERE p.id_personaje = $1
        AND lower(pb.path_bonus_type) = 'feat_cost'
        AND pb.path_bonus_level <= COALESCE(p.personaje_level, 0)
      GROUP BY f.feat_id`, [id_personaje])
  return new Map(rows.filter(r => r.costo != null).map(r => [Number(r.feat_id), Math.max(0, Number(r.costo))]))
}

/** Costo de un feat para los Pokémon de ese entrenador */
const costoDeFeat = async (id_personaje, feat_id, run = query) =>
  (await costosDeFeat(id_personaje, run)).get(Number(feat_id)) ?? COSTO_FEAT

module.exports = { COSTO_FEAT, costosDeFeat, costoDeFeat }
