// Usar un item de medicina/baya que cura HP: elige objetivo (cualquier
// entrenador o Pokémon de la party), valida la tirada, cura sin pasar del HP
// máximo real y gasta una unidad, todo en una transacción.
const { metaTrasQuitar } = require('../lib/estados')
const { query, transaction, SCHEMA } = require('../config/db')
const personajeSvc = require('./personaje.service')
const { parseCuracion, parsePP, parseEstado } = require('../lib/item_curacion')
const { bonoCuracionPokemon, curacionDeRuta } = require('../lib/curacion_ruta')
const { gastarUsoDeRuta } = require('../lib/path_usos')
const { NO_VOLATILES } = require('../lib/estados')
const TPPM = `"${SCHEMA}"."personaje_pokemon_moves"`

const T   = `"${SCHEMA}"."personaje"`
const TPP = `"${SCHEMA}"."personaje_pokemon"`
const TEQ = `"${SCHEMA}"."personaje_equipo"`
const TUP = `"${SCHEMA}"."usuarios_partida"`
const TI  = `"${SCHEMA}"."items"`

/** ¿La partida tiene la iniciativa en marcha? Sin turnos no hay periodo de gracia. */
const enCombate = async (id_partida) => {
  const { rows } = await query(
    `SELECT iniciativa->>'estado' = 'activa' AS activa FROM "${SCHEMA}"."partida" WHERE id_partida = $1`, [id_partida])
  return !!rows[0]?.activa
}

/**
 * @param user_id      quien usa el item (debe ser el dueño del personaje)
 * @param destino      { tipo: 'personaje'|'pokemon', id_personaje, id_personaje_pokemon? }
 * @param tirada       resultado de los dados (solo si el item los lleva)
 * @returns { error } | { curado, hp, hpMax, objetivo, cantidad }
 */
const usar = async (id_personaje, id_equipo, user_id, destino, tirada) => {
  const { rows } = await query(
    `SELECT eq.personaje_equipo_cantidad AS cantidad, i.item_type, i.item_description, i.item_name,
            up.id_partida
       FROM ${TEQ} eq
       JOIN ${TI} i ON i.item_id = eq.id_item
       JOIN ${T} p ON p.id_personaje = eq.id_personaje
       JOIN ${TUP} up ON up.id_usuarios_partida = p.id_usuario_partida
      WHERE eq.id_personaje_equipo = $1 AND eq.id_personaje = $2 AND up.user_id = $3`,
    [id_equipo, id_personaje, user_id])
  const it = rows[0]
  if (!it || Number(it.cantidad) < 1) return { error: 'notfound' }

  const pp = parsePP(it)
  if (pp) return usarPP(id_equipo, it, pp, destino)

  const est = parseEstado(it)
  if (est) return usarEstado(id_equipo, it, est, destino)

  const cura = parseCuracion(it)
  if (!cura) return { error: 'noaplica' }

  // La party de la mesa: de ahí sale el HP máximo real y se valida que el
  // objetivo sea de esta partida.
  const party = await personajeSvc.findParty(it.id_partida)
  const dueno = party.find(c => Number(c.id_personaje) === Number(destino?.id_personaje))
  if (!dueno) return { error: 'objetivo' }

  const esPokemon = destino.tipo === 'pokemon'
  const pk = esPokemon
    ? dueno.pokemons.find(p => Number(p.id_personaje_pokemon) === Number(destino.id_personaje_pokemon))
    : null
  if (esPokemon && !pk) return { error: 'objetivo' }

  const max = Number(esPokemon ? pk.pokemon_hp : dueno.personaje_hp) || 0
  const actual = Number((esPokemon ? pk.pokemon_current_hp : dueno.personaje_current_hp) ?? max)
  const debilitado = actual <= 0

  if (cura.revive && (!esPokemon || !debilitado)) return { error: 'revive' }
  if (!cura.revive && esPokemon && debilitado) return { error: 'debilitado' }

  let curado = cura.fijo
  if (cura.dados) {
    curado = Number(tirada)
    if (!Number.isInteger(curado) || curado < cura.min || curado > cura.max) return { error: 'tirada', min: cura.min, max: cura.max }
  }
  // Nurse nv 2: quien usa el item suma su WIS al curar a un Pokémon
  const bonoRuta = esPokemon ? await bonoCuracionPokemon(id_personaje) : 0
  curado += bonoRuta
  const nuevo = Math.min(max, actual + curado)

  return transaction(async (client) => {
    const gasto = await client.query(
      `UPDATE ${TEQ} SET personaje_equipo_cantidad = personaje_equipo_cantidad - 1
        WHERE id_personaje_equipo = $1 AND personaje_equipo_cantidad > 0`, [id_equipo])
    if (!gasto.rowCount) return { error: 'notfound' }
    if (esPokemon) {
      await client.query(`UPDATE ${TPP} SET pokemon_current_hp = $1 WHERE id_personaje_pokemon = $2`, [nuevo, pk.id_personaje_pokemon])
    } else {
      await client.query(`UPDATE ${T} SET personaje_current_hp = $1 WHERE id_personaje = $2`, [nuevo, dueno.id_personaje])
    }
    return {
      curado: nuevo - actual, hp: nuevo, hpMax: max, cantidad: Number(it.cantidad) - 1, bono_ruta: bonoRuta,
      objetivo: esPokemon ? (pk.pokemon_apodo || 'Pokémon') : (dueno.nombre_personaje || 'Jugador'),
    }
  })
}

// ── Curación que da la ruta (Nurse) ─────────────────────────────────────────

// La partida del personaje, solo si es de quien hace la petición
const partidaDe = async (id_personaje, user_id) => {
  const { rows } = await query(
    `SELECT up.id_partida FROM ${T} p
       JOIN ${TUP} up ON up.id_usuarios_partida = p.id_usuario_partida
      WHERE p.id_personaje = $1 AND up.user_id = $2`, [id_personaje, user_id])
  return rows[0]?.id_partida ?? null
}

// El objetivo dentro de la party de esa partida: { dueno, pk, esPokemon } o null
const objetivoEnParty = async (id_partida, destino) => {
  const party = await personajeSvc.findParty(id_partida)
  const dueno = party.find(c => Number(c.id_personaje) === Number(destino?.id_personaje))
  if (!dueno) return null
  const esPokemon = destino?.tipo === 'pokemon'
  const pk = esPokemon
    ? dueno.pokemons.find(p => Number(p.id_personaje_pokemon) === Number(destino.id_personaje_pokemon))
    : null
  if (esPokemon && !pk) return null
  return { dueno, pk, esPokemon }
}

/** Lo que el panel de items necesita saber de la curación de la ruta */
const curacionRuta = (id_personaje) => curacionDeRuta(id_personaje)

/**
 * Da la golosina del Pokéchef: cura sus dados (+WIS si es un Pokémon) y gasta
 * un uso del contador del rasgo.
 */
const usarGolosina = async (id_personaje, user_id, destino, tirada) => {
  const id_partida = await partidaDe(id_personaje, user_id)
  if (id_partida == null) return { error: 'notfound' }
  const { golosina, bono_pokemon } = await curacionDeRuta(id_personaje)
  if (!golosina) return { error: 'notfound' }
  if (golosina.actual < 1) return { error: 'sinUsos' }

  const obj = await objetivoEnParty(id_partida, destino)
  if (!obj) return { error: 'objetivo' }
  const { dueno, pk, esPokemon } = obj
  const max = Number(esPokemon ? pk.pokemon_hp : dueno.personaje_hp) || 0
  const actual = Number((esPokemon ? pk.pokemon_current_hp : dueno.personaje_current_hp) ?? max)
  if (esPokemon && actual <= 0) return { error: 'debilitado' }

  const t = Number(tirada)
  if (!Number.isInteger(t) || t < golosina.min || t > golosina.max) return { error: 'tirada', min: golosina.min, max: golosina.max }
  const bonoRuta = esPokemon ? bono_pokemon : 0
  const nuevo = Math.min(max, actual + t + bonoRuta)

  return transaction(async (client) => {
    const run = (q, p) => client.query(q, p)
    const gasto = await gastarUsoDeRuta(id_personaje, golosina.clave, null, run)
    if (gasto.error) return { error: 'sinUsos' }
    if (esPokemon) {
      await client.query(`UPDATE ${TPP} SET pokemon_current_hp = $1 WHERE id_personaje_pokemon = $2`, [nuevo, pk.id_personaje_pokemon])
    } else {
      await client.query(`UPDATE ${T} SET personaje_current_hp = $1 WHERE id_personaje = $2`, [nuevo, dueno.id_personaje])
    }
    return {
      curado: nuevo - actual, hp: nuevo, hpMax: max, cantidad: gasto.actual, bono_ruta: bonoRuta,
      objetivo: esPokemon ? (pk.pokemon_apodo || 'Pokémon') : (dueno.nombre_personaje || 'Jugador'),
    }
  })
}

/**
 * Field Medic (Nurse nv 9): con la prueba de Medicine a la DC, quita un estado
 * no volátil a un Pokémon. Sin usos: es una acción. Si no llega, no pasa nada.
 * @param tirada  el total de la prueba (d20 + bono de Medicine)
 */
const primerosAuxilios = async (id_personaje, user_id, destino, tirada, estado) => {
  const id_partida = await partidaDe(id_personaje, user_id)
  if (id_partida == null) return { error: 'notfound' }
  const { primeros_auxilios: pa } = await curacionDeRuta(id_personaje)
  if (!pa) return { error: 'notfound' }
  const obj = await objetivoEnParty(id_partida, { ...destino, tipo: 'pokemon' })
  if (!obj) return { error: 'objetivo' }
  const { pk } = obj

  const clave = String(estado || '').toLowerCase()
  const tiene = String(pk.personaje_pokemon_estados ?? '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean)
  if (!NO_VOLATILES.includes(clave) || !tiene.includes(clave)) return { error: 'estado' }
  const total = Number(tirada)
  if (!Number.isInteger(total)) return { error: 'tirada' }
  const nombre = pk.pokemon_apodo || 'Pokémon'
  if (total < pa.dc) return { tipoEfecto: 'estado', exito: false, curados: [], dc: pa.dc, total, objetivo: nombre }

  const quedan = tiene.filter(e => e !== clave)
  const valor = quedan.length ? quedan.join(',') : null
  const meta = JSON.stringify(metaTrasQuitar(pk.personaje_pokemon_estados_meta, [clave], valor, await enCombate(id_partida)))
  await query(
    `UPDATE ${TPP} SET personaje_pokemon_estados = $1, personaje_pokemon_estados_meta = $3::jsonb
      WHERE id_personaje_pokemon = $2`, [valor, pk.id_personaje_pokemon, meta])
  return { tipoEfecto: 'estado', exito: true, curados: [clave], dc: pa.dc, total, objetivo: nombre }
}

// Devuelve PP a un movimiento (o a todos) de un Pokémon de la party. No pasa del
// máximo; los movimientos con max 0 son ilimitados y no cuentan. Si no habría
// ningún cambio se rechaza, para no gastar el item en balde.
const usarPP = async (id_equipo, it, pp, destino) => {
  const party = await personajeSvc.findParty(it.id_partida)
  const dueno = party.find(c => Number(c.id_personaje) === Number(destino?.id_personaje))
  const pk = dueno?.pokemons.find(p => Number(p.id_personaje_pokemon) === Number(destino?.id_personaje_pokemon))
  if (!pk) return { error: 'objetivo' }

  const { rows: moves } = await query(
    `SELECT personaje_pokemon_moves_id AS id, personaje_pokemon_moves_current_pp AS cur,
            personaje_pokemon_moves_max_pp AS max
       FROM ${TPPM} WHERE personaje_pokemon_moves_personaje_pokemon_id = $1`, [pk.id_personaje_pokemon])
  let elegidos = moves.filter(m => Number(m.max) > 0)
  if (!pp.todos) {
    elegidos = elegidos.filter(m => Number(m.id) === Number(destino?.id_move))
    if (!elegidos.length) return { error: 'move' }
  }
  elegidos = elegidos.filter(m => Number(m.cur) < Number(m.max))
  if (!elegidos.length) return { error: 'lleno' }

  return transaction(async (client) => {
    const gasto = await client.query(
      `UPDATE ${TEQ} SET personaje_equipo_cantidad = personaje_equipo_cantidad - 1
        WHERE id_personaje_equipo = $1 AND personaje_equipo_cantidad > 0`, [id_equipo])
    if (!gasto.rowCount) return { error: 'notfound' }
    let restaurado = 0
    for (const m of elegidos) {
      const nuevo = Math.min(Number(m.max), Number(m.cur) + pp.cantidad)
      restaurado += nuevo - Number(m.cur)
      await client.query(`UPDATE ${TPPM} SET personaje_pokemon_moves_current_pp = $1 WHERE personaje_pokemon_moves_id = $2`, [nuevo, m.id])
    }
    return { tipoEfecto: 'pp', restaurado, movimientos: elegidos.length, cantidad: Number(it.cantidad) - 1,
      objetivo: pk.pokemon_apodo || 'Pokémon' }
  })
}

// Quita estados alterados a un entrenador o Pokémon de la party. Si el objetivo
// no tiene ninguno de los que cura el item se rechaza, para no gastarlo en balde.
const usarEstado = async (id_equipo, it, est, destino) => {
  const party = await personajeSvc.findParty(it.id_partida)
  const dueno = party.find(c => Number(c.id_personaje) === Number(destino?.id_personaje))
  const esPokemon = destino?.tipo === 'pokemon'
  const pk = esPokemon
    ? dueno?.pokemons.find(p => Number(p.id_personaje_pokemon) === Number(destino.id_personaje_pokemon)) : null
  if (!dueno || (esPokemon && !pk)) return { error: 'objetivo' }

  const tiene = String((esPokemon ? pk.personaje_pokemon_estados : dueno.personaje_estados) ?? '')
    .split(',').map(e => e.trim().toLowerCase()).filter(Boolean)

  let quitar
  if (est.modo === 'todos') quitar = tiene
  else if (est.modo === 'uno') quitar = tiene.filter(e => e === String(destino?.estado || '').toLowerCase())
  // "Poison" cura también el envenenamiento grave
  else quitar = tiene.filter(e => est.estados.includes(e) || (e === 'envenenado_grave' && est.estados.includes('envenenado')))
  if (est.modo === 'uno' && !destino?.estado) return { error: 'estado' }
  if (!quitar.length) return { error: 'sinEstado' }

  const quedan = tiene.filter(e => !quitar.includes(e))
  const combate = await enCombate(it.id_partida)
  return transaction(async (client) => {
    const gasto = await client.query(
      `UPDATE ${TEQ} SET personaje_equipo_cantidad = personaje_equipo_cantidad - 1
        WHERE id_personaje_equipo = $1 AND personaje_equipo_cantidad > 0`, [id_equipo])
    if (!gasto.rowCount) return { error: 'notfound' }
    const valor = quedan.length ? quedan.join(',') : null
    // Lo curado pierde sus datos y entra en periodo de gracia
    const meta = JSON.stringify(metaTrasQuitar(esPokemon ? pk.personaje_pokemon_estados_meta : dueno.personaje_estados_meta, quitar, valor, combate))
    if (esPokemon) {
      await client.query(`UPDATE ${TPP} SET personaje_pokemon_estados = $1, personaje_pokemon_estados_meta = $3::jsonb WHERE id_personaje_pokemon = $2`, [valor, pk.id_personaje_pokemon, meta])
    } else {
      await client.query(`UPDATE ${T} SET personaje_estados = $1, personaje_estados_meta = $3::jsonb WHERE id_personaje = $2`, [valor, dueno.id_personaje, meta])
    }
    return { tipoEfecto: 'estado', curados: quitar, cantidad: Number(it.cantidad) - 1,
      objetivo: esPokemon ? (pk.pokemon_apodo || 'Pokémon') : (dueno.nombre_personaje || 'Jugador') }
  })
}

module.exports = { usar, curacionRuta, usarGolosina, primerosAuxilios }
