// Quién puede tocar qué. Una sola consulta por comprobación: en serverless el
// pool es de 2 conexiones y esto corre en casi todas las peticiones.
const { query, SCHEMA } = require('../config/db')
const TP   = `"${SCHEMA}"."personaje"`
const TPP  = `"${SCHEMA}"."personaje_pokemon"`
const TUP  = `"${SCHEMA}"."usuarios_partida"`
const TPA  = `"${SCHEMA}"."partida"`
const TU   = `"${SCHEMA}"."usuarios"`
const TR   = `"${SCHEMA}"."roles"`
const TMP  = `"${SCHEMA}"."master_pokemon"`
const TMN  = `"${SCHEMA}"."master_npc"`
const TMC  = `"${SCHEMA}"."master_campo"`
const TN   = `"${SCHEMA}"."notas"`
const TD   = `"${SCHEMA}"."personaje_details"`

const esId = (v) => /^\d+$/.test(String(v ?? ''))

/**
 * Relación del usuario con un personaje.
 * @returns null si no existe; si no { dueno, dm, miembro, id_partida }
 *   dueno   → el personaje es suyo
 *   dm      → es máster y la partida del personaje es suya
 *   miembro → está en la misma partida (puede leer)
 */
const dePersonaje = async (id_personaje, user) => {
  if (!esId(id_personaje)) return null
  const { rows } = await query(
    `SELECT up.user_id, up.id_partida, pa.owner_partida,
            EXISTS (SELECT 1 FROM ${TUP} m WHERE m.id_partida = up.id_partida AND m.user_id = $2) AS miembro
       FROM ${TP} p
       JOIN ${TUP} up ON up.id_usuarios_partida = p.id_usuario_partida
       JOIN ${TPA} pa ON pa.id_partida = up.id_partida
      WHERE p.id_personaje = $1`,
    [id_personaje, user.user_id])
  const f = rows[0]
  if (!f) return null
  const dueno = Number(f.user_id) === Number(user.user_id)
  const dm = user.role === 'master' && Number(f.owner_partida) === Number(user.user_id)
  return { dueno, dm, miembro: dueno || dm || f.miembro === true, id_partida: f.id_partida }
}

/** Relación del usuario con una partida: { dueno, miembro } o null si no existe. */
const dePartida = async (id_partida, user) => {
  if (!esId(id_partida)) return null
  const { rows } = await query(
    `SELECT pa.owner_partida,
            EXISTS (SELECT 1 FROM ${TUP} m WHERE m.id_partida = pa.id_partida AND m.user_id = $2) AS miembro
       FROM ${TPA} pa WHERE pa.id_partida = $1`,
    [id_partida, user.user_id])
  const f = rows[0]
  if (!f) return null
  const dueno = user.role === 'master' && Number(f.owner_partida) === Number(user.user_id)
  return { dueno, miembro: dueno || f.miembro === true }
}

/** ¿Ese Pokémon es de ese personaje? */
const pokemonEsDe = async (id_personaje_pokemon, id_personaje) => {
  if (!esId(id_personaje_pokemon) || !esId(id_personaje)) return false
  const { rows } = await query(
    `SELECT 1 FROM ${TPP} WHERE id_personaje_pokemon = $1 AND id_personaje = $2`,
    [id_personaje_pokemon, id_personaje])
  return rows.length > 0
}

/** Personaje al que pertenece una nota / un detalle (o null). */
const personajeDeNota = async (id_nota) => {
  if (!esId(id_nota)) return null
  const { rows } = await query(`SELECT id_personaje FROM ${TN} WHERE id_nota = $1`, [id_nota])
  return rows[0]?.id_personaje ?? null
}
const personajeDeDetalle = async (id_detalle) => {
  if (!esId(id_detalle)) return null
  const { rows } = await query(`SELECT id_personaje FROM ${TD} WHERE id_personaje_detail = $1`, [id_detalle])
  return rows[0]?.id_personaje ?? null
}

/**
 * Pokémon del máster: 'dueno' si es suyo, 'mesa' si está invocado en una
 * partida en la que el usuario participa (lo puede leer), o null.
 */
const deMasterPokemon = async (id_master_pokemon, user) => {
  if (!esId(id_master_pokemon)) return null
  const { rows } = await query(
    `SELECT mp.id_master,
            EXISTS (SELECT 1 FROM ${TMC} c
                      JOIN ${TUP} m ON m.id_partida = c.id_partida AND m.user_id = $2
                     WHERE c.id_master_pokemon = mp.id_master_pokemon) AS en_mesa
       FROM ${TMP} mp WHERE mp.id_master_pokemon = $1`,
    [id_master_pokemon, user.user_id])
  const f = rows[0]
  if (!f) return null
  if (user.role === 'master' && Number(f.id_master) === Number(user.user_id)) return 'dueno'
  return f.en_mesa === true ? 'mesa' : null
}

const masterNpcEsDe = async (id_master_npc, user_id) => {
  if (!esId(id_master_npc)) return false
  const { rows } = await query(
    `SELECT 1 FROM ${TMN} WHERE id_master_npc = $1 AND id_master = $2`, [id_master_npc, user_id])
  return rows.length > 0
}

/** Rol actual del usuario en la BD (el del token puede tener hasta 8 h). */
const rolVigente = async (user_id) => {
  const { rows } = await query(
    `SELECT r.role_name, u.user_activo
       FROM ${TU} u JOIN ${TR} r ON r.role_id = u.role_id
      WHERE u.user_id = $1`, [user_id])
  const f = rows[0]
  if (!f || f.user_activo === false) return null
  return f.role_name
}

module.exports = {
  esId, dePersonaje, dePartida, pokemonEsDe, personajeDeNota, personajeDeDetalle,
  deMasterPokemon, masterNpcEsDe, rolVigente,
}
