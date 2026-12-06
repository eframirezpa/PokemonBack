// Skills que la ruta del entrenador da a sus Pokémon (Hobbyist nv 15,
// Multitalented: "each of your Pokémon may become proficient in one additional
// skill of your choice. You may choose a different skill per Pokémon").
//
// En personaje_path_bonus conviven dos clases de fila de tipo 'skill':
//
//   target 'all_pokemon'                       → la skill general, elegida al
//                                                 confirmar el nivel. Vale para
//                                                 todos, también los que lleguen
//                                                 después.
//   target 'pokemon' + personaje_path_bonus_pokemon_id
//                                              → la propia de un Pokémon. Reemplaza
//                                                 a la general DEL MISMO NIVEL solo
//                                                 para él.
//
// No se copian a pokemon_skills: se resuelven al leer.
const { query, SCHEMA } = require('../config/db')

const TPPB = `"${SCHEMA}"."personaje_path_bonus"`

/**
 * Resuelve qué skills de ruta tiene un Pokémon.
 * Recibe las filas (puras, para poder probarlo sin BD).
 *
 * @param filas [{ skill, nivel, pokemon_id }]
 * @returns [{ skill, nivel, propia }] — una por nivel
 */
const resolverSkillsDeRuta = (filas, id_personaje_pokemon) => {
  const porNivel = new Map()
  for (const f of filas || []) {
    const propia = f.pokemon_id != null
    if (propia && Number(f.pokemon_id) !== Number(id_personaje_pokemon)) continue
    const nivel = Number(f.nivel) || 0
    const ya = porNivel.get(nivel)
    // La propia gana a la general; entre iguales se queda la primera
    if (!ya || (propia && !ya.propia)) porNivel.set(nivel, { skill: f.skill, nivel, propia })
  }
  return [...porNivel.values()].sort((a, b) => a.nivel - b.nivel)
}

const filasDe = async (id_personaje, id_personaje_pokemon, run = query) => {
  const { rows } = await run(
    `SELECT personaje_path_bonus_llave AS skill,
            personaje_path_bonus_level AS nivel,
            personaje_path_bonus_pokemon_id AS pokemon_id
       FROM ${TPPB}
      WHERE personaje_path_bonus_personaje_id = $1
        AND lower(personaje_path_bonus_type)  = 'skill'
        AND lower(personaje_path_bonus_value) = 'prof'
        AND ((lower(personaje_path_bonus_target) = 'all_pokemon' AND personaje_path_bonus_pokemon_id IS NULL)
          OR (lower(personaje_path_bonus_target) = 'pokemon'     AND personaje_path_bonus_pokemon_id = $2))
      ORDER BY personaje_path_bonus_level, personaje_path_bonus_id`,
    [id_personaje, id_personaje_pokemon])
  return rows
}

/** Las skills de ruta de un Pokémon: [{ skill, nivel, propia }] */
const skillsDeRutaPokemon = async (id_personaje, id_personaje_pokemon, run = query) => {
  if (id_personaje == null) return []
  return resolverSkillsDeRuta(await filasDe(id_personaje, id_personaje_pokemon, run), id_personaje_pokemon)
}

/**
 * Cambia la skill de ruta de UN Pokémon. skill null (o la misma que la
 * general) quita la propia y vuelve a la general.
 *
 * @returns { ok, path_skills } o { error: 'sin_rasgo' | 'skill' }
 */
const setSkillDeRutaPokemon = async (id_personaje, id_personaje_pokemon, skill, nivel = null, run = query) => {
  const { rows: generales } = await run(
    `SELECT personaje_path_bonus_llave AS skill, personaje_path_bonus_level AS nivel
       FROM ${TPPB}
      WHERE personaje_path_bonus_personaje_id = $1
        AND lower(personaje_path_bonus_type)   = 'skill'
        AND lower(personaje_path_bonus_value)  = 'prof'
        AND lower(personaje_path_bonus_target) = 'all_pokemon'
        AND personaje_path_bonus_pokemon_id IS NULL
      ORDER BY personaje_path_bonus_level DESC, personaje_path_bonus_id`, [id_personaje])
  // Solo quien ya tiene el rasgo (eligió la general al subir de nivel) puede
  // cambiarla por Pokémon
  const general = nivel == null ? generales[0] : generales.find(g => Number(g.nivel) === Number(nivel))
  if (!general) return { error: 'sin_rasgo' }

  let nombre = null
  if (skill != null && String(skill).trim() !== '') {
    const { rows } = await run(
      `SELECT skill_name FROM "${SCHEMA}"."skills" WHERE lower(skill_name) = lower($1) LIMIT 1`,
      [String(skill).trim()])
    if (!rows.length) return { error: 'skill' }
    nombre = rows[0].skill_name
  }

  await run(
    `DELETE FROM ${TPPB}
      WHERE personaje_path_bonus_personaje_id = $1
        AND personaje_path_bonus_pokemon_id  = $2
        AND personaje_path_bonus_level       = $3
        AND lower(personaje_path_bonus_type) = 'skill'`,
    [id_personaje, id_personaje_pokemon, general.nivel])

  if (nombre && nombre.toLowerCase() !== String(general.skill).toLowerCase()) {
    await run(
      `INSERT INTO ${TPPB} (
         personaje_path_bonus_personaje_id, personaje_path_bonus_type,
         personaje_path_bonus_llave, personaje_path_bonus_value,
         personaje_path_bonus_target, personaje_path_bonus_level,
         personaje_path_bonus_pokemon_id
       ) VALUES ($1, 'skill', $2, 'prof', 'pokemon', $3, $4)`,
      [id_personaje, nombre, general.nivel, id_personaje_pokemon])
  }
  return { ok: true, path_skills: await skillsDeRutaPokemon(id_personaje, id_personaje_pokemon, run) }
}

module.exports = { resolverSkillsDeRuta, skillsDeRutaPokemon, setSkillDeRutaPokemon }
