// Lo que cambia en la mesa durante el juego: vida, agotamiento y salvaciones de muerte, estados alterados y las banderas que pone el DM.
// Salió de personaje.service.js (2026-11-29), que lo sigue exportando: quien
// lo importaba de allí no nota la diferencia.
const { query, transaction, SCHEMA } = require('../config/db')
const { sanearEstados, sanearMeta } = require('../lib/estados')
const T   = `"${SCHEMA}"."personaje"`
const TPP = `"${SCHEMA}"."personaje_pokemon"`

// Actualiza campos de combate del personaje (HP actual, exhaust, dsts, dstf, SR)
// La vida puede llegar como valor (`current_hp`) o como diferencia
// (`delta_hp`, con `tope_hp` opcional). La diferencia la suma la base de
// datos: si el DM y el jugador tocan la vida a la vez, no se pisan.
const setDeVida = (sets, params, col, colMax, { current_hp, delta_hp, tope_hp }) => {
  const delta = Number(delta_hp)
  if (delta_hp !== undefined && delta_hp !== null && Number.isFinite(delta)) {
    params.push(Math.trunc(delta))
    const suma = `COALESCE(${col}, ${colMax}, 0) + $${params.length}`
    const tope = Number(tope_hp)
    if (tope_hp !== undefined && tope_hp !== null && Number.isFinite(tope)) {
      params.push(Math.max(0, Math.trunc(tope)))
      // Curar no pasa del tope, pero tampoco baja a quien ya estaba por encima
      sets.push(`${col} = GREATEST(0, LEAST(${suma}, GREATEST($${params.length}, COALESCE(${col}, ${colMax}, 0))))`)
    } else {
      sets.push(`${col} = GREATEST(0, ${suma})`)
    }
  } else if (current_hp !== undefined && current_hp !== null) {
    params.push(current_hp); sets.push(`${col} = $${params.length}`)
  }
}

const updateCombate = async (id_personaje, { current_hp, delta_hp, tope_hp, exhaust_lvl, dsts, dstf, sr }) => {
  const sets = [], params = []
  const add = (col, val) => { if (val !== undefined && val !== null) { params.push(val); sets.push(`${col} = $${params.length}`) } }
  setDeVida(sets, params, 'personaje_current_hp', 'personaje_hp', { current_hp, delta_hp, tope_hp })
  add('personaje_exahust_lvl', exhaust_lvl)
  add('personaje_dsts', dsts)
  add('personaje_dstf', dstf)
  add('personaje_sr', sr)
  if (!sets.length) return null
  params.push(id_personaje)
  const { rows } = await query(
    `UPDATE ${T} SET ${sets.join(', ')} WHERE id_personaje = $${params.length} RETURNING *`, params
  )
  return rows[0] || null
}

// Actualiza campos de combate de un Pokémon del personaje
const updatePokemonCombate = async (id_personaje_pokemon, { current_hp, delta_hp, tope_hp, exhaust_lvl, dsts, dstf }) => {
  const sets = [], params = []
  const add = (col, val) => { if (val !== undefined && val !== null) { params.push(val); sets.push(`${col} = $${params.length}`) } }
  setDeVida(sets, params, 'pokemon_current_hp', 'pokemon_hp', { current_hp, delta_hp, tope_hp })
  add('personaje_pokemon_exahust_lvl', exhaust_lvl)
  add('personaje_pokemon_dsts', dsts)
  add('personaje_pokemon_dstf', dstf)
  if (!sets.length) return null
  params.push(id_personaje_pokemon)
  const { rows } = await query(
    `UPDATE ${TPP} SET ${sets.join(', ')} WHERE id_personaje_pokemon = $${params.length} RETURNING *`, params
  )
  return rows[0] || null
}

// meta: undefined = se conservan los datos que sigan valiendo
const setEstadosPersonaje = async (id_personaje, estados, meta) => {
  const texto = sanearEstados(estados)
  const { rows } = await query(
    `UPDATE ${T} SET personaje_estados = $2,
            personaje_estados_meta = $3::jsonb
      WHERE id_personaje = $1 RETURNING personaje_estados, personaje_estados_meta`,
    [id_personaje, texto, JSON.stringify(sanearMeta(meta === undefined ? await metaActual(T, 'personaje', 'id_personaje', id_personaje) : meta, texto))])
  return rows.length ? { estados: rows[0].personaje_estados, meta: rows[0].personaje_estados_meta } : { error: 'notfound' }
}

const metaActual = async (tabla, prefijo, col, id) => {
  const { rows } = await query(`SELECT ${prefijo}_estados_meta AS m FROM ${tabla} WHERE ${col} = $1`, [id])
  return rows[0]?.m ?? null
}

/** El Pokémon tiene que ser del personaje que pide: si no, no se actualiza nada */
const setEstadosPokemon = async (id_personaje, id_personaje_pokemon, estados, meta) => {
  const texto = sanearEstados(estados)
  const m = meta === undefined ? await metaActual(TPP, 'personaje_pokemon', 'id_personaje_pokemon', id_personaje_pokemon) : meta
  const { rows } = await query(
    `UPDATE ${TPP} SET personaje_pokemon_estados = $3, personaje_pokemon_estados_meta = $4::jsonb
      WHERE id_personaje_pokemon = $2 AND id_personaje = $1
      RETURNING personaje_pokemon_estados, personaje_pokemon_estados_meta`,
    [id_personaje, id_personaje_pokemon, texto, JSON.stringify(sanearMeta(m, texto))])
  return rows.length ? { estados: rows[0].personaje_pokemon_estados, meta: rows[0].personaje_pokemon_estados_meta } : { error: 'notfound' }
}

// "En centro Pokémon" (personaje_en_centro_pokemon): sin él, el entrenador no
// mueve, libera ni transfiere Pokémon de su cinturón y Femputadora.
const setCentroPokemon = async (id_personaje, en_centro) => {
  const { rows } = await query(
    `UPDATE ${T} SET personaje_en_centro_pokemon = $1 WHERE id_personaje = $2
     RETURNING id_personaje, personaje_en_centro_pokemon`,
    [!!en_centro, id_personaje]
  )
  return rows[0] || null
}

const enCentroPokemon = async (id_personaje) => {
  const { rows } = await query(
    `SELECT personaje_en_centro_pokemon FROM ${T} WHERE id_personaje = $1`, [id_personaje])
  return !!rows[0]?.personaje_en_centro_pokemon
}

// Activa/desactiva la edición del personaje (personaje_is_editable)
const setEditable = async (id_personaje, is_editable) => {
  const { rows } = await query(
    `UPDATE ${T} SET personaje_is_editable = $1 WHERE id_personaje = $2
     RETURNING id_personaje, personaje_is_editable`,
    [!!is_editable, id_personaje]
  )
  return rows[0] || null
}

// Marca/desmarca el punto de inspiración (personaje_inspirado). Lo activa el
// máster desde el mismo panel donde activa la edición.
const setInspirado = async (id_personaje, inspirado) => {
  const { rows } = await query(
    `UPDATE ${T} SET personaje_inspirado = $1 WHERE id_personaje = $2
     RETURNING id_personaje, personaje_inspirado`,
    [!!inspirado, id_personaje]
  )
  return rows[0] || null
}

// Gasta el punto. La condición va en el UPDATE: dos clics seguidos (o dos
// pestañas) no pueden usar la misma inspiración dos veces.
const usarInspiracion = async (id_personaje) => {
  const { rows } = await query(
    `UPDATE ${T} SET personaje_inspirado = false
      WHERE id_personaje = $1 AND personaje_inspirado
      RETURNING id_personaje, personaje_inspirado`, [id_personaje])
  return rows[0] || null
}

module.exports = {
  updateCombate,
  updatePokemonCombate,
  setEstadosPersonaje,
  setEstadosPokemon,
  setCentroPokemon,
  enCentroPokemon,
  setEditable,
  setInspirado,
  usarInspiracion,
}
