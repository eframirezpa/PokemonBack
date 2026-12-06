// Guru nv 9 (Body): "all of your Pokémon have access to two of their
// abilities, if two are available".
//
// Cada Pokémon arranca con una pasiva (personaje_pokemon_pasiva). Con el rasgo
// puede sumar una segunda de las NO ocultas de su especie; las ocultas siguen
// llegando por su propio feat. Se lee del catálogo (path_bonus_type
// 'second_ability'), así que vale para los que ya pasaron el nivel.
const { query, SCHEMA } = require('../config/db')
const { rasgoDeRutaPokemon } = require('./path_stats')

const MAX_NO_OCULTAS = 2

// Habilidades no ocultas de la especie del Pokémon, y cuáles ya tiene
const estado = async (id_personaje_pokemon, run = query) => {
  const { rows: especie } = await run(
    `SELECT a.ability_id, a.ability_name
       FROM "${SCHEMA}"."personaje_pokemon" pp
       JOIN "${SCHEMA}"."pokemon" pk ON pk.pokemon_id = pp.id_pokemon
       JOIN LATERAL (VALUES
         (pk.pokemon_ability_1, pk.pokemon_ability_1_is_hidden),
         (pk.pokemon_ability_2, pk.pokemon_ability_2_is_hidden),
         (pk.pokemon_ability_3, pk.pokemon_ability_3_is_hidden),
         (pk.pokemon_ability_4, pk.pokemon_ability_4_is_hidden)
       ) AS s(id, oculta) ON s.id IS NOT NULL AND COALESCE(s.oculta, 0) = 0
       JOIN "${SCHEMA}"."abilities" a ON a.ability_id = s.id
      WHERE pp.id_personaje_pokemon = $1`, [id_personaje_pokemon])
  const { rows: tiene } = await run(
    `SELECT id_abilitie FROM "${SCHEMA}"."personaje_pokemon_pasiva" WHERE id_personaje_pokemon = $1`,
    [id_personaje_pokemon])
  const propias = new Set(tiene.map(r => Number(r.id_abilitie)))
  const noOcultas = especie.filter((a, i, arr) => arr.findIndex(x => x.ability_id === a.ability_id) === i)
  const usadas = noOcultas.filter(a => propias.has(Number(a.ability_id))).length
  return { noOcultas, propias, usadas }
}

/**
 * La segunda pasiva que la ruta deja elegir: null si la ruta no la da;
 * { disponible, opciones } si la da (disponible = todavía puede tomar una).
 */
const pasivaDeRuta = async (id_personaje, id_personaje_pokemon, run = query) => {
  if (!await rasgoDeRutaPokemon(id_personaje, 'second_ability', run)) return null
  const { noOcultas, propias, usadas } = await estado(id_personaje_pokemon, run)
  const opciones = noOcultas.filter(a => !propias.has(Number(a.ability_id)))
    .map(a => ({ ability_id: Number(a.ability_id), ability_name: a.ability_name }))
  return { disponible: usadas < MAX_NO_OCULTAS && opciones.length > 0, opciones }
}

/** Suma la segunda pasiva. { ok } o { error: 'notfound' | 'lleno' | 'opcion' } */
const agregarPasivaDeRuta = async (id_personaje, id_personaje_pokemon, ability_id, run = query) => {
  const p = await pasivaDeRuta(id_personaje, id_personaje_pokemon, run)
  if (!p) return { error: 'notfound' }
  if (!p.disponible) return { error: 'lleno' }
  if (!p.opciones.some(o => o.ability_id === Number(ability_id))) return { error: 'opcion' }
  await run(
    `INSERT INTO "${SCHEMA}"."personaje_pokemon_pasiva" (id_abilitie, id_personaje_pokemon) VALUES ($1, $2)`,
    [Number(ability_id), id_personaje_pokemon])
  return { ok: true }
}

module.exports = { pasivaDeRuta, agregarPasivaDeRuta }
