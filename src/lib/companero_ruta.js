// Ranger nv 9 (Partners): "after each long rest, you may choose one of your
// Pokémon to be your partner for the day. Your partner Pokémon may add your
// Wisdom modifier to any skill check they make. They may also add your Wisdom
// modifier to attack rolls made against wild Pokémon."
//
// La elección se guarda en personaje_path_bonus (tipo 'partner', con el
// pokemon_id) y el descanso largo del entrenador la borra: tras descansar se
// vuelve a elegir. Las skills del compañero suman el modificador de WIS del
// entrenador (ruta_extra en cada skill del detalle). Lo de los ataques contra
// salvajes queda como aviso: la app no distingue un salvaje de un Pokémon de
// un entrenador del DM.
const { query, SCHEMA } = require('../config/db')
const { maximoEnProsa } = require('./recurso_formula')

const TPPB = `"${SCHEMA}"."personaje_path_bonus"`

const rasgo = async (id_personaje, run = query) => {
  const { rows } = await run(
    `SELECT pb.path_bonus_feature_name, pb.path_bonus_level, pb.path_bonus_uses_formula, pb.path_bonus_uses_limit
       FROM "${SCHEMA}"."personaje" p
       JOIN "${SCHEMA}"."path_bonus" pb ON pb.path_id = p.personaje_path
      WHERE p.id_personaje = $1
        AND lower(pb.path_bonus_type) = 'partner'
        AND pb.path_bonus_level <= COALESCE(p.personaje_level, 0)
      ORDER BY pb.path_bonus_level DESC LIMIT 1`, [id_personaje])
  return rows[0] || null
}

const elegido = async (id_personaje, run = query) => {
  const { rows } = await run(
    `SELECT personaje_path_bonus_pokemon_id AS idpp FROM ${TPPB}
      WHERE personaje_path_bonus_personaje_id = $1
        AND lower(personaje_path_bonus_type) = 'partner'
      ORDER BY personaje_path_bonus_id DESC LIMIT 1`, [id_personaje])
  return rows[0]?.idpp != null ? Number(rows[0].idpp) : null
}

/**
 * Lo que Partners significa para un Pokémon.
 * @returns null (la ruta no lo da) | { nombre, bono, es, libre }
 *   es:    este Pokémon es el compañero de hoy
 *   libre: todavía no se eligió compañero desde el último descanso largo
 */
const companeroDeRuta = async (id_personaje, id_personaje_pokemon, run = query) => {
  if (id_personaje == null) return null
  const r = await rasgo(id_personaje, run)
  if (!r) return null
  const actual = await elegido(id_personaje, run)
  const bono = await maximoEnProsa(r.path_bonus_uses_formula || 'Wis modifier', id_personaje, r.path_bonus_uses_limit, run)
  return {
    nombre: r.path_bonus_feature_name,
    bono: Number(bono) || 0,
    es: actual != null && actual === Number(id_personaje_pokemon),
    libre: actual == null,
  }
}

/** Elige compañero. Solo si no hay uno desde el último descanso largo. */
const elegirCompanero = async (id_personaje, id_personaje_pokemon, run = query) => {
  const r = await rasgo(id_personaje, run)
  if (!r) return { error: 'notfound' }
  if (await elegido(id_personaje, run) != null) return { error: 'ya' }
  const { rows: suyo } = await run(
    `SELECT 1 FROM "${SCHEMA}"."personaje_pokemon" WHERE id_personaje_pokemon = $1 AND id_personaje = $2`,
    [id_personaje_pokemon, id_personaje])
  if (!suyo.length) return { error: 'pokemon' }
  await run(
    `INSERT INTO ${TPPB} (
       personaje_path_bonus_personaje_id, personaje_path_bonus_type,
       personaje_path_bonus_llave, personaje_path_bonus_value,
       personaje_path_bonus_target, personaje_path_bonus_level,
       personaje_path_bonus_pokemon_id
     ) VALUES ($1, 'partner', 'partner', 'long rest', 'pokemon', $2, $3)`,
    [id_personaje, r.path_bonus_level, id_personaje_pokemon])
  return { ok: true }
}

/** El descanso largo del entrenador deja elegir de nuevo */
const soltarCompanero = async (run, id_personaje) => {
  await run(
    `DELETE FROM ${TPPB} WHERE personaje_path_bonus_personaje_id = $1
        AND lower(personaje_path_bonus_type) = 'partner'`, [id_personaje])
}

module.exports = { companeroDeRuta, elegirCompanero, soltarCompanero }
