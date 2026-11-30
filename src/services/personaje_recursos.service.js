// Recursos que se gastan y se recuperan: usos de ruta y de feats, dados de golpe, puntos de vínculo y PP de los movimientos.
// Salió de personaje.service.js (2026-11-29), que lo sigue exportando: quien
// lo importaba de allí no nota la diferencia.
const { query, transaction, SCHEMA } = require('../config/db')
const { esRecurso, esTerreno, MAX_TERRENO, opcionesDeTerreno, pideTerreno, proficienciaDe,
        filasDeRecurso, filasDeTerreno, recursosDeFeats } = require('../lib/feat_recursos')
const { bondExtraDelPersonaje, rutaDelBonoBond, setBondNivel, opcionesDeBond, spendBondPoints, setBondPoints } = require('../lib/bond')
const { maximoOCero, maximoEnProsa, esDado } = require('../lib/recurso_formula')
const T   = `"${SCHEMA}"."personaje"`
const TPP = `"${SCHEMA}"."personaje_pokemon"`
const TPPM = `"${SCHEMA}"."personaje_pokemon_moves"`
const TPF   = `"${SCHEMA}"."personaje_feat"`
const TPFB  = `"${SCHEMA}"."personaje_feat_bonus"`
const TPPB  = `"${SCHEMA}"."personaje_path_bonus"`

// Gasta PP de un movimiento aprendido. No baja de 0 ni permite cantidades <= 0.
// Los movimientos de PP ilimitado (max 0, p. ej. Struggle) no gastan nada.
const spendMovePP = async (id_personaje, id_personaje_pokemon, id_move_row, cantidadRaw) => {
  const n = Math.floor(Number(cantidadRaw))
  if (!Number.isFinite(n) || n < 1) return { error: 'cantidad' }
  const { rows } = await query(
    `SELECT pm.personaje_pokemon_moves_current_pp AS actual, pm.personaje_pokemon_moves_max_pp AS max
       FROM ${TPPM} pm JOIN ${TPP} pp ON pp.id_personaje_pokemon = pm.personaje_pokemon_moves_personaje_pokemon_id
      WHERE pm.personaje_pokemon_moves_id = $1
        AND pm.personaje_pokemon_moves_personaje_pokemon_id = $2
        AND pp.id_personaje = $3`,
    [id_move_row, id_personaje_pokemon, id_personaje])
  if (!rows.length) return { error: 'notfound' }
  const { actual, max } = rows[0]
  if (Number(max) === 0) return { ok: true, current_pp: 0, max_pp: 0, unlimited: true }
  if (n > Number(actual)) return { error: 'insufficient', current_pp: Number(actual) }
  const { rows: upd } = await query(
    `UPDATE ${TPPM} SET personaje_pokemon_moves_current_pp = personaje_pokemon_moves_current_pp - $1
      WHERE personaje_pokemon_moves_id = $2
      RETURNING personaje_pokemon_moves_current_pp AS current_pp, personaje_pokemon_moves_max_pp AS max_pp`,
    [n, id_move_row])
  return { ok: true, ...upd[0] }
}

// Fija los PP de un movimiento (gestión manual). El actual nunca supera al máximo.
const setMovePP = async (id_personaje, id_personaje_pokemon, id_move_row, currentRaw, maxRaw) => {
  const max = Math.floor(Number(maxRaw))
  const cur = Math.floor(Number(currentRaw))
  if (!Number.isFinite(max) || !Number.isFinite(cur) || max < 0 || cur < 0) return { error: 'cantidad' }
  const { rows } = await query(
    `SELECT 1 FROM ${TPPM} pm JOIN ${TPP} pp ON pp.id_personaje_pokemon = pm.personaje_pokemon_moves_personaje_pokemon_id
      WHERE pm.personaje_pokemon_moves_id = $1
        AND pm.personaje_pokemon_moves_personaje_pokemon_id = $2
        AND pp.id_personaje = $3`,
    [id_move_row, id_personaje_pokemon, id_personaje])
  if (!rows.length) return { error: 'notfound' }
  const { rows: upd } = await query(
    `UPDATE ${TPPM} SET personaje_pokemon_moves_max_pp = $1::int,
                        personaje_pokemon_moves_current_pp = LEAST($2::int, $1::int)
      WHERE personaje_pokemon_moves_id = $3
      RETURNING personaje_pokemon_moves_current_pp AS current_pp, personaje_pokemon_moves_max_pp AS max_pp`,
    [max, cur, id_move_row])
  return { ok: true, ...upd[0] }
}

// Gasta puntos de un recurso de ruta. Como los PP: nunca baja de 0 ni sube del
// máximo, que se recalcula de la columna del personaje.
const spendPathResource = async (id_personaje, id_bonus, cantidad) => {
  const n = Math.max(1, Math.floor(Number(cantidad) || 1))
  const { rows } = await query(
    `SELECT personaje_path_bonus_value AS columna, personaje_path_bonus_target AS actual
       FROM ${TPPB} WHERE personaje_path_bonus_id = $1
        AND personaje_path_bonus_personaje_id = $2
        AND (lower(personaje_path_bonus_type) = 'resource'
          OR personaje_path_bonus_llave ~* '^d[0-9]+$')`, [id_bonus, id_personaje])
  if (!rows[0]) return { error: 'notfound' }
  const actual = Math.max(0, Number(rows[0].actual) || 0)
  if (actual < n) return { error: 'insufficient', actual }
  const nuevo = actual - n
  await query(
    `UPDATE ${TPPB} SET personaje_path_bonus_target = $1 WHERE personaje_path_bonus_id = $2`,
    [String(nuevo), id_bonus])
  return { actual: nuevo }
}

// Fija el valor actual (el lápiz). El máximo NO se toca: se deriva del personaje.
const setPathResource = async (id_personaje, id_bonus, actualRaw) => {
  const { rows } = await query(
    `SELECT pb.personaje_path_bonus_value AS columna
       FROM ${TPPB} pb WHERE pb.personaje_path_bonus_id = $1
        AND pb.personaje_path_bonus_personaje_id = $2
        AND (lower(pb.personaje_path_bonus_type) = 'resource'
          OR pb.personaje_path_bonus_llave ~* '^d[0-9]+$')`, [id_bonus, id_personaje])
  if (!rows[0]) return { error: 'notfound' }
  // El Battle Dice saca su tope de una fórmula en prosa, no de una columna
  const maximo = (await maximoOCero(rows[0].columna, { id_personaje }))
    || (await maximoEnProsa(rows[0].columna, id_personaje, 'minimum 1')) || 0
  const actual = Math.min(Math.max(0, Math.floor(Number(actualRaw) || 0)), maximo)
  await query(
    `UPDATE ${TPPB} SET personaje_path_bonus_target = $1 WHERE personaje_path_bonus_id = $2`,
    [String(actual), id_bonus])
  return { actual, maximo }
}

// Gasta puntos de un recurso de feat. Mismas reglas que el de ruta: nunca baja
// de 0 y el máximo se recalcula de la columna que nombra la llave.
const filaRecursoFeat = async (id_personaje, id_bonus) => {
  const { rows } = await query(
    `SELECT fb.personaje_feat_bonus_type  AS tipo,
            fb.personaje_feat_bonus_llave AS columna,
            fb.personaje_feat_bonus_value AS actual
       FROM ${TPFB} fb
       JOIN ${TPF} pf ON pf.personaje_feat_id = fb.personaje_feat_bonus_personaje_feat_id
      WHERE fb.personaje_feat_bonus_id = $1
        AND pf.personaje_id = $2
        AND (fb.personaje_feat_bonus_type ILIKE '%points%'
          OR fb.personaje_feat_bonus_type ILIKE 'terrain')`, [id_bonus, id_personaje])
  return rows[0] || null
}

// El tope: el de terreno es siempre 1, y el de puntos sale de la columna que
// nombra su llave. En el de terreno la llave guarda el terreno elegido, no una
// fórmula, así que resolverla daría 0 y dejaría el recurso inservible.
const maximoDeRecursoFeat = (fila, id_personaje) =>
  esTerreno(fila.tipo) ? MAX_TERRENO : maximoOCero(fila.columna, { id_personaje })

const spendFeatResource = async (id_personaje, id_bonus, cantidad) => {
  const n = Math.max(1, Math.floor(Number(cantidad) || 1))
  const fila = await filaRecursoFeat(id_personaje, id_bonus)
  if (!fila) return { error: 'notfound' }
  const actual = Math.max(0, Number(fila.actual) || 0)
  if (actual < n) return { error: 'insufficient', actual }
  const nuevo = actual - n
  await query(
    `UPDATE ${TPFB} SET personaje_feat_bonus_value = $1 WHERE personaje_feat_bonus_id = $2`,
    [String(nuevo), id_bonus])
  return { actual: nuevo }
}

// Fija el valor actual (el lápiz). El máximo NO se toca: sale del personaje.
const setFeatResource = async (id_personaje, id_bonus, actualRaw) => {
  const fila = await filaRecursoFeat(id_personaje, id_bonus)
  if (!fila) return { error: 'notfound' }
  const maximo = await maximoDeRecursoFeat(fila, id_personaje)
  const actual = Math.min(Math.max(0, Math.floor(Number(actualRaw) || 0)), maximo)
  await query(
    `UPDATE ${TPFB} SET personaje_feat_bonus_value = $1 WHERE personaje_feat_bonus_id = $2`,
    [String(actual), id_bonus])
  return { actual, maximo }
}

// ── Dados de golpe disponibles (hit_dice_left sobre hit_dice_pool) ──────────
// Se comportan igual que los Extra Points de la ruta: gastar nunca baja de 0 y
// el lápiz nunca sube del total. hit_dice_pool NO se edita aquí; su única
// fuente es la subida de nivel, que lo deja siempre en el nivel actual.
//
// Entrenador y Pokémon comparten el mecanismo y cambian solo en la tabla, la
// columna y el filtro. El del Pokémon lleva además el dueño, para que nadie
// gaste los dados de un Pokémon ajeno.
const DADOS = {
  trainer: { tabla: T,   col: 'personaje_hit_dice_left', filtro: 'id_personaje = $1' },
  pokemon: { tabla: TPP, col: 'pokemon_hit_dice_left',   filtro: 'id_personaje_pokemon = $1 AND id_personaje = $2' },
}

const leerDados = async (quien, params) => {
  const d = DADOS[quien]
  const { rows } = await query(
    `SELECT COALESCE(${d.col}, 0) AS actual, COALESCE(hit_dice_pool, 0) AS maximo
       FROM ${d.tabla} WHERE ${d.filtro}`, params)
  return rows[0] ? { actual: Number(rows[0].actual), maximo: Number(rows[0].maximo) } : null
}

const escribirDados = (quien, params, valor) => {
  const d = DADOS[quien]
  return query(
    `UPDATE ${d.tabla} SET ${d.col} = $${params.length + 1} WHERE ${d.filtro}`,
    [...params, valor])
}

const gastarDados = async (quien, params, cantidad) => {
  const n = Math.max(1, Math.floor(Number(cantidad) || 1))
  const cur = await leerDados(quien, params)
  if (!cur) return { error: 'notfound' }
  if (cur.actual < n) return { error: 'insufficient', actual: cur.actual, maximo: cur.maximo }
  const actual = cur.actual - n
  await escribirDados(quien, params, actual)
  return { actual, maximo: cur.maximo }
}

const fijarDados = async (quien, params, actualRaw) => {
  const cur = await leerDados(quien, params)
  if (!cur) return { error: 'notfound' }
  const actual = Math.min(Math.max(0, Math.floor(Number(actualRaw) || 0)), cur.maximo)
  await escribirDados(quien, params, actual)
  return { actual, maximo: cur.maximo }
}

const spendHitDice       = (id_personaje, cantidad)       => gastarDados('trainer', [id_personaje], cantidad)

const setHitDice         = (id_personaje, actual)         => fijarDados('trainer', [id_personaje], actual)

const spendHitDicePokemon = (id_personaje, idpp, cantidad) => gastarDados('pokemon', [idpp, id_personaje], cantidad)

const setHitDicePokemon   = (id_personaje, idpp, actual)   => fijarDados('pokemon', [idpp, id_personaje], actual)

// Mueve a mano el vínculo de un Pokémon, un escalón arriba o abajo. Los puntos
// gastables no se tocan: son otra cosa.
const updateBondPoints = (id_personaje, id_personaje_pokemon, bond_id) =>
  setBondNivel(id_personaje, id_personaje_pokemon, bond_id)

// Los tres vínculos entre los que puede moverse, para pintar el desplegable
const bondOpciones = (id_personaje_pokemon) => opcionesDeBond(id_personaje_pokemon)

// Puntos de vínculo gastables del Pokémon, con el mismo contrato que los demás
const gastarBondPoints = (id, idpp, cantidad) => spendBondPoints(id, idpp, cantidad)

const fijarBondPoints  = (id, idpp, valor)    => setBondPoints(id, idpp, valor)

module.exports = {
  spendMovePP,
  setMovePP,
  spendPathResource,
  setPathResource,
  spendFeatResource,
  setFeatResource,
  spendHitDice,
  setHitDice,
  spendHitDicePokemon,
  setHitDicePokemon,
  updateBondPoints,
  bondOpciones,
  gastarBondPoints,
  fijarBondPoints,
}
