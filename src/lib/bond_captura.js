// Commander nv 5 (Follow Me): "any new Pokémon you catch or hatch get a +1
// bonus to Bond Level, max Bond Level +2". Se aplica al atrapar con la
// captura automática de la mesa (services/captura.service.js). El nivel sale
// de la tabla bonds (bond_level); sin vínculo cuenta como Neutral (0).
const { SCHEMA } = require('../config/db')
const { valorDeRuta } = require('./path_stats')

const TOPE = 2

/** Sube el vínculo del Pokémon recién atrapado. { de, a } si cambió; null si no */
const bondAlCapturar = async (run, id_personaje, id_personaje_pokemon) => {
  const bono = await valorDeRuta(id_personaje, 'bond_on_capture', 'pokemon', run)
  if (!bono) return null
  const { rows } = await run(
    `SELECT COALESCE(b.bond_level, 0) AS nivel
       FROM "${SCHEMA}"."personaje_pokemon" pp
       LEFT JOIN "${SCHEMA}"."bonds" b ON b.bond_id = pp.personaje_pokemon_bond
      WHERE pp.id_personaje_pokemon = $1`, [id_personaje_pokemon])
  if (!rows.length) return null
  const de = Number(rows[0].nivel) || 0
  const a = Math.min(TOPE, de + bono)
  if (a <= de) return null
  const { rowCount } = await run(
    `UPDATE "${SCHEMA}"."personaje_pokemon"
        SET personaje_pokemon_bond = (SELECT bond_id FROM "${SCHEMA}"."bonds" WHERE bond_level = $2 ORDER BY bond_id LIMIT 1)
      WHERE id_personaje_pokemon = $1
        AND EXISTS (SELECT 1 FROM "${SCHEMA}"."bonds" WHERE bond_level = $2)`, [id_personaje_pokemon, a])
  return rowCount ? { de, a } : null
}

module.exports = { bondAlCapturar }
