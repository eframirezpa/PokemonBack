// Researcher nv 9 (Evolution Expert): "When one of your Pokémon evolves, you
// may use two of its evolution points to spend on a feat".
//
// Al evolucionar, el jugador puede apartar 2 de los puntos de stat: el reparto
// queda con 2 menos y el Pokémon se lleva un CRÉDITO de feat, guardado en
// personaje_path_bonus (tipo 'evolution_feat', con su pokemon_id). El feat se
// elige luego con el mismo selector del lápiz (EntrenarFeatPokemon), que gasta
// el crédito. Así no se duplica el selector de feats dentro de la evolución.
const { query, SCHEMA } = require('../config/db')

const TPPB = `"${SCHEMA}"."personaje_path_bonus"`

/** { nombre, costo, nivel } si la ruta del entrenador lo da; null si no */
const featEnEvolucion = async (id_personaje, run = query) => {
  if (id_personaje == null) return null
  const { rows } = await run(
    `SELECT pb.path_bonus_feature_name, pb.path_bonus_value, pb.path_bonus_level
       FROM "${SCHEMA}"."personaje" p
       JOIN "${SCHEMA}"."path_bonus" pb ON pb.path_id = p.personaje_path
      WHERE p.id_personaje = $1
        AND lower(pb.path_bonus_type) = 'evolution_feat'
        AND pb.path_bonus_level <= COALESCE(p.personaje_level, 0)
      ORDER BY pb.path_bonus_level DESC LIMIT 1`, [id_personaje])
  const b = rows[0]
  if (!b) return null
  return {
    nombre: b.path_bonus_feature_name,
    costo: Number.parseInt(b.path_bonus_value, 10) || 2,
    nivel: Number(b.path_bonus_level),
  }
}

/** Cuántos feats por evolución le quedan por elegir a este Pokémon */
const creditosFeat = async (id_personaje, id_personaje_pokemon, run = query) => {
  const { rows } = await run(
    `SELECT COUNT(*)::int AS n FROM ${TPPB}
      WHERE personaje_path_bonus_personaje_id = $1
        AND personaje_path_bonus_pokemon_id = $2
        AND lower(personaje_path_bonus_type) = 'evolution_feat'`,
    [id_personaje, id_personaje_pokemon])
  return rows[0]?.n || 0
}

const darCredito = async (run, id_personaje, id_personaje_pokemon, nivel, especie) => {
  await run(
    `INSERT INTO ${TPPB} (
       personaje_path_bonus_personaje_id, personaje_path_bonus_type,
       personaje_path_bonus_llave, personaje_path_bonus_value,
       personaje_path_bonus_target, personaje_path_bonus_level,
       personaje_path_bonus_pokemon_id
     ) VALUES ($1, 'evolution_feat', $2, 'pending', 'pokemon', $3, $4)`,
    [id_personaje, String(especie || 'evolucion'), nivel, id_personaje_pokemon])
}

/** Gasta un crédito. true si había alguno. */
const gastarCredito = async (run, id_personaje, id_personaje_pokemon) => {
  const { rowCount } = await run(
    `DELETE FROM ${TPPB} WHERE personaje_path_bonus_id = (
       SELECT personaje_path_bonus_id FROM ${TPPB}
        WHERE personaje_path_bonus_personaje_id = $1
          AND personaje_path_bonus_pokemon_id = $2
          AND lower(personaje_path_bonus_type) = 'evolution_feat'
        ORDER BY personaje_path_bonus_id LIMIT 1)`,
    [id_personaje, id_personaje_pokemon])
  return rowCount > 0
}

module.exports = { featEnEvolucion, creditosFeat, darCredito, gastarCredito }
