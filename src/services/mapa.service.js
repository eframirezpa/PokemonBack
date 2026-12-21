// Mapas de combate (plan-mapas-combate.md). Etapa 1: biblioteca de mapas de la
// partida, cuál está puesto en la mesa y dónde está cada token.
//
// Todo esto solo existe para las partidas con partida_mapas encendido; quién
// puede llamar a qué lo decide mapa.controller.js.
const { query, SCHEMA } = require('../config/db')
const {
  sanearCalibracion, cabe, ladoDeTalla, dimensiones, leerCapa, escribirCapa, capaEntera, pintarCapa, huellaEnCapa,
} = require('../lib/mapa')

const TPA = `"${SCHEMA}"."partida"`
const TM  = `"${SCHEMA}"."mapa"`
const TT  = `"${SCHEMA}"."mapa_token"`
const TP  = `"${SCHEMA}"."personaje"`
const TPP = `"${SCHEMA}"."personaje_pokemon"`
const TUP = `"${SCHEMA}"."usuarios_partida"`
const TMC = `"${SCHEMA}"."master_campo"`
const TMP = `"${SCHEMA}"."master_pokemon"`
const TMN = `"${SCHEMA}"."master_npc"`
const TNM = `"${SCHEMA}"."npc_monster"`
const TPK = `"${SCHEMA}"."pokemon"`

// Mapas guardados por partida. No es un límite de juego: evita que la
// biblioteca crezca sin fin.
const MAX_MAPAS = 40

const COLS_MAPA = `id_mapa, mapa_nombre, mapa_imagen, mapa_ancho_px, mapa_alto_px,
                   mapa_celda_px, mapa_offset_x, mapa_offset_y, mapa_ft_celda`

const mapaDeFila = (f) => f && f.id_mapa != null ? {
  id: f.id_mapa, nombre: f.mapa_nombre, imagen: f.mapa_imagen,
  ancho: f.mapa_ancho_px, alto: f.mapa_alto_px,
  celda: Number(f.mapa_celda_px), offsetX: Number(f.mapa_offset_x), offsetY: Number(f.mapa_offset_y),
  ftCelda: f.mapa_ft_celda,
} : null

// De quién es cada token: la columna que lo guarda
const COLUMNA = { personaje: 'id_personaje', pokemon: 'id_personaje_pokemon', campo: 'id_campo' }

const tokenDeFila = (f) => {
  const tipo = f.id_personaje != null ? 'personaje' : f.id_personaje_pokemon != null ? 'pokemon' : 'campo'
  return { id: f.id_mapa_token, tipo, ref: f[COLUMNA[tipo]], col: f.token_col, fila: f.token_fila, lado: f.token_lado }
}

/** ¿La partida tiene los mapas encendidos? */
const encendido = async (id_partida) => {
  const { rows } = await query(`SELECT partida_mapas FROM ${TPA} WHERE id_partida = $1`, [id_partida])
  return rows[0]?.partida_mapas === true
}

/** La biblioteca de la partida, el más nuevo primero */
const listar = async (id_partida) => {
  const { rows } = await query(
    `SELECT ${COLS_MAPA} FROM ${TM} WHERE id_partida = $1 ORDER BY id_mapa DESC`, [id_partida])
  return rows.map(mapaDeFila)
}

/**
 * El mapa puesto en la mesa con sus tokens, o { mapa: null } si no hay.
 * `niebla` (casillas reveladas) va para todos: es niebla de confianza, la
 * tapa cada pantalla. `zonas` (casillas prohibidas) solo se le manda al DM:
 * los jugadores no las ven, el servidor les rechaza el movimiento.
 * Las dos en base64, o null (todo tapado / ninguna zona).
 */
const activo = async (id_partida, esDm = false) => {
  const { rows } = await query(
    `SELECT m.id_mapa, m.mapa_nombre, m.mapa_imagen, m.mapa_ancho_px, m.mapa_alto_px,
            m.mapa_celda_px, m.mapa_offset_x, m.mapa_offset_y, m.mapa_ft_celda, m.mapa_niebla, m.mapa_zonas
       FROM ${TPA} pa JOIN ${TM} m ON m.id_mapa = pa.id_mapa_activo
      WHERE pa.id_partida = $1`, [id_partida])
  const mapa = mapaDeFila(rows[0])
  if (!mapa) return { mapa: null, tokens: [] }
  const { cols, filas } = dimensiones(mapa)
  // Pasan por leerCapa: lo guardado para otro tamaño de tablero no vale
  const capas = {
    niebla: escribirCapa(leerCapa(rows[0].mapa_niebla, cols, filas)),
    ...(esDm ? { zonas: escribirCapa(leerCapa(rows[0].mapa_zonas, cols, filas)) } : {}),
  }
  const { rows: tokens } = await query(
    `SELECT id_mapa_token, id_personaje, id_personaje_pokemon, id_campo, token_col, token_fila, token_lado
       FROM ${TT} WHERE id_mapa = $1 ORDER BY id_mapa_token`, [mapa.id])
  return { mapa, tokens: tokens.map(tokenDeFila), ...capas }
}

const crear = async (id_partida, { nombre, imagen, ...calibracion }) => {
  const cal = sanearCalibracion(calibracion)
  const n = String(nombre ?? '').trim().slice(0, 80)
  if (!cal || !n || !imagen) return { error: 'datos' }
  const { rows: cnt } = await query(`SELECT COUNT(*)::int AS c FROM ${TM} WHERE id_partida = $1`, [id_partida])
  if (cnt[0].c >= MAX_MAPAS) return { error: 'tope' }
  const { rows } = await query(
    `INSERT INTO ${TM} (id_partida, mapa_nombre, mapa_imagen, mapa_ancho_px, mapa_alto_px,
                        mapa_celda_px, mapa_offset_x, mapa_offset_y, mapa_ft_celda)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING ${COLS_MAPA}`,
    [id_partida, n, imagen, cal.ancho, cal.alto, cal.celda, cal.offsetX, cal.offsetY, cal.ftCelda])
  return { mapa: mapaDeFila(rows[0]) }
}

/**
 * Cambia el nombre o la calibración. La imagen no se cambia: otra imagen es
 * otro mapa. Si al recalibrar quedan tokens fuera del tablero, se quitan: es
 * mejor volver a colocarlos que tener un token en una casilla que no existe.
 */
const actualizar = async (id_partida, id_mapa, { nombre, ...calibracion }) => {
  const { rows: act } = await query(
    `SELECT ${COLS_MAPA} FROM ${TM} WHERE id_mapa = $1 AND id_partida = $2`, [id_mapa, id_partida])
  const previo = mapaDeFila(act[0])
  if (!previo) return { error: 'notfound' }
  const cal = sanearCalibracion({
    ancho: previo.ancho, alto: previo.alto,
    celda: calibracion.celda ?? previo.celda,
    offsetX: calibracion.offsetX ?? previo.offsetX,
    offsetY: calibracion.offsetY ?? previo.offsetY,
    ftCelda: calibracion.ftCelda ?? previo.ftCelda,
  })
  const n = nombre === undefined ? previo.nombre : String(nombre ?? '').trim().slice(0, 80)
  if (!cal || !n) return { error: 'datos' }
  const { rows } = await query(
    `UPDATE ${TM} SET mapa_nombre = $3, mapa_celda_px = $4, mapa_offset_x = $5, mapa_offset_y = $6,
                      mapa_ft_celda = $7, updated_at = now()
      WHERE id_mapa = $1 AND id_partida = $2
      RETURNING ${COLS_MAPA}`,
    [id_mapa, id_partida, n, cal.celda, cal.offsetX, cal.offsetY, cal.ftCelda])
  const mapa = mapaDeFila(rows[0])
  // Otro número de casillas: la niebla y las zonas ya no corresponden a nada
  const antes = dimensiones(previo), ahora = dimensiones(mapa)
  if (antes.cols !== ahora.cols || antes.filas !== ahora.filas) {
    await query(`UPDATE ${TM} SET mapa_niebla = NULL, mapa_zonas = NULL WHERE id_mapa = $1`, [id_mapa])
  }
  const { rows: toks } = await query(`SELECT id_mapa_token, token_col, token_fila, token_lado FROM ${TT} WHERE id_mapa = $1`, [id_mapa])
  const fuera = toks.filter(t => !cabe(mapa, t.token_col, t.token_fila, t.token_lado)).map(t => t.id_mapa_token)
  if (fuera.length) await query(`DELETE FROM ${TT} WHERE id_mapa_token = ANY($1::int[])`, [fuera])
  return { mapa }
}

const borrar = async (id_partida, id_mapa) => {
  const { rows } = await query(
    `DELETE FROM ${TM} WHERE id_mapa = $1 AND id_partida = $2 RETURNING mapa_imagen`, [id_mapa, id_partida])
  return rows.length > 0
}

/** Pone un mapa en la mesa, o lo quita con null. Los tokens del mapa se conservan. */
const activar = async (id_partida, id_mapa) => {
  if (id_mapa == null) {
    await query(`UPDATE ${TPA} SET id_mapa_activo = NULL, updated_at = now() WHERE id_partida = $1`, [id_partida])
    return { ok: true }
  }
  // El mapa tiene que ser de esta partida: sale del propio UPDATE
  const { rows } = await query(
    `UPDATE ${TPA} pa SET id_mapa_activo = m.id_mapa, updated_at = now()
       FROM ${TM} m
      WHERE pa.id_partida = $1 AND m.id_mapa = $2 AND m.id_partida = pa.id_partida
      RETURNING m.id_mapa`, [id_partida, id_mapa])
  return rows.length ? { ok: true } : { error: 'notfound' }
}

/**
 * De quién es la criatura de un token y cuánto ocupa, comprobando que sea de
 * ESTA partida.
 * @returns null si no existe aquí; si no { user_id, lado } (user_id null en lo del DM)
 */
const duenoDe = async (id_partida, tipo, ref) => {
  if (tipo === 'personaje') {
    const { rows } = await query(
      `SELECT up.user_id FROM ${TP} p JOIN ${TUP} up ON up.id_usuarios_partida = p.id_usuario_partida
        WHERE p.id_personaje = $1 AND up.id_partida = $2`, [ref, id_partida])
    return rows[0] ? { user_id: rows[0].user_id, lado: 1 } : null
  }
  if (tipo === 'pokemon') {
    const { rows } = await query(
      `SELECT up.user_id, pk.pokemon_size AS talla FROM ${TPP} pp
         JOIN ${TP} p ON p.id_personaje = pp.id_personaje
         JOIN ${TUP} up ON up.id_usuarios_partida = p.id_usuario_partida
         LEFT JOIN ${TPK} pk ON pk.pokemon_id = pp.id_pokemon
        WHERE pp.id_personaje_pokemon = $1 AND up.id_partida = $2`, [ref, id_partida])
    return rows[0] ? { user_id: rows[0].user_id, lado: ladoDeTalla(rows[0].talla) } : null
  }
  if (tipo === 'campo') {
    const { rows } = await query(
      `SELECT COALESCE(pk.pokemon_size, nm.npc_monster_size) AS talla
         FROM ${TMC} c
         LEFT JOIN ${TMP} mp ON mp.id_master_pokemon = c.id_master_pokemon
         LEFT JOIN ${TPK} pk ON pk.pokemon_id = mp.id_pokemon
         LEFT JOIN ${TMN} mn ON mn.id_master_npc = c.id_master_npc
         LEFT JOIN ${TNM} nm ON nm.npc_monster_id = mn.id_npc_monster
        WHERE c.id_campo = $1 AND c.id_partida = $2`, [ref, id_partida])
    return rows[0] ? { user_id: null, lado: ladoDeTalla(rows[0].talla) } : null
  }
  return null
}

/** ¿Puede este usuario tocar ese token? El DM, todos; un jugador, lo suyo. */
const puedeMover = (dueno, user_id, esDm) =>
  !!dueno && (esDm || (dueno.user_id != null && Number(dueno.user_id) === Number(user_id)))

/**
 * Coloca un token o lo mueve (es lo mismo: cada criatura tiene uno por mapa).
 * (col, fila) es la esquina superior izquierda; una criatura grande ocupa
 * `lado` casillas hacia la derecha y hacia abajo.
 * Movimiento libre, sin límite de pies (el límite por turno es la etapa 4).
 * Solo se exige que quepa en el mapa y no pise a nadie.
 */
const colocar = async (id_partida, user_id, esDm, { tipo, ref, col, fila }) => {
  const columna = COLUMNA[tipo]
  const id = Number(ref), c = Number(col), f = Number(fila)
  if (!columna || !Number.isInteger(id)) return { error: 'datos' }
  const { mapa, niebla, zonas } = await activo(id_partida, true)
  if (!mapa) return { error: 'sinmapa' }
  const dueno = await duenoDe(id_partida, tipo, id)
  if (!puedeMover(dueno, user_id, esDm)) return { error: 'permiso' }
  const lado = dueno.lado
  if (!cabe(mapa, c, f, lado)) return { error: 'fuera' }
  // Un jugador solo se mueve por lo revelado y fuera de las zonas prohibidas. El DM, por donde quiera.
  if (!esDm) {
    const { cols, filas } = dimensiones(mapa)
    if (!huellaEnCapa(leerCapa(niebla, cols, filas), cols, c, f, lado, true)) return { error: 'niebla' }
    if (huellaEnCapa(leerCapa(zonas, cols, filas), cols, c, f, lado, false)) return { error: 'zona' }
  }
  const { rows: ocupada } = await query(
    `SELECT 1 FROM ${TT} WHERE id_mapa = $1 AND ${columna} IS DISTINCT FROM $5::int
        AND token_col < $2::int + $4::int AND $2::int < token_col + token_lado
        AND token_fila < $3::int + $4::int AND $3::int < token_fila + token_lado
      LIMIT 1`, [mapa.id, c, f, lado, id])
  if (ocupada.length) return { error: 'ocupada' }
  const { rows } = await query(
    `INSERT INTO ${TT} (id_mapa, ${columna}, token_col, token_fila, token_lado) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id_mapa, ${columna}) WHERE ${columna} IS NOT NULL
     DO UPDATE SET token_col = EXCLUDED.token_col, token_fila = EXCLUDED.token_fila,
                   token_lado = EXCLUDED.token_lado, updated_at = now()
     RETURNING id_mapa_token, id_personaje, id_personaje_pokemon, id_campo, token_col, token_fila, token_lado`,
    [mapa.id, id, c, f, lado])
  return { token: tokenDeFila(rows[0]) }
}

/** Saca un token del mapa (la criatura vuelve a la bandeja de sin colocar) */
const quitar = async (id_partida, user_id, esDm, { tipo, ref }) => {
  const columna = COLUMNA[tipo]
  const id = Number(ref)
  if (!columna || !Number.isInteger(id)) return { error: 'datos' }
  const { mapa } = await activo(id_partida)
  if (!mapa) return { error: 'sinmapa' }
  if (!puedeMover(await duenoDe(id_partida, tipo, id), user_id, esDm)) return { error: 'permiso' }
  await query(`DELETE FROM ${TT} WHERE id_mapa = $1 AND ${columna} = $2`, [mapa.id, id])
  return { ok: true }
}

const COLUMNA_CAPA = { niebla: 'mapa_niebla', zonas: 'mapa_zonas' }

/**
 * El DM pinta una capa del mapa puesto en la mesa.
 *   capa  → 'niebla' (valor true = revelar) o 'zonas' (valor true = prohibir)
 *   rect  → { col, fila, ancho, alto }; o `todo: true` para la capa entera
 * @returns { mapa: id, capa, datos } con la capa nueva en base64 (null si quedó vacía)
 */
const pintar = async (id_partida, { capa, valor, rect, todo }) => {
  const columna = COLUMNA_CAPA[capa]
  if (!columna || typeof valor !== 'boolean') return { error: 'datos' }
  const r = todo ? null : {
    col: Number(rect?.col), fila: Number(rect?.fila), ancho: Number(rect?.ancho), alto: Number(rect?.alto),
  }
  if (r && !(Number.isInteger(r.col) && Number.isInteger(r.fila) && r.ancho >= 1 && r.alto >= 1
    && Number.isInteger(r.ancho) && Number.isInteger(r.alto))) return { error: 'datos' }
  const { rows } = await query(
    `SELECT m.id_mapa, m.mapa_ancho_px, m.mapa_alto_px, m.mapa_celda_px, m.mapa_offset_x, m.mapa_offset_y, m.${columna} AS capa
       FROM ${TPA} pa JOIN ${TM} m ON m.id_mapa = pa.id_mapa_activo WHERE pa.id_partida = $1`, [id_partida])
  if (!rows[0]) return { error: 'sinmapa' }
  const { cols, filas } = dimensiones({
    ancho: rows[0].mapa_ancho_px, alto: rows[0].mapa_alto_px, celda: Number(rows[0].mapa_celda_px),
    offsetX: Number(rows[0].mapa_offset_x), offsetY: Number(rows[0].mapa_offset_y),
  })
  let bits = r ? pintarCapa(leerCapa(rows[0].capa, cols, filas), cols, filas, r, valor) : capaEntera(cols, filas, valor)
  // Sin ningún bit puesto se guarda NULL, que es como nace
  if (!bits.some(b => b !== 0)) bits = null
  const datos = escribirCapa(bits)
  await query(`UPDATE ${TM} SET ${columna} = $2, updated_at = now() WHERE id_mapa = $1`, [rows[0].id_mapa, datos])
  return { mapa: rows[0].id_mapa, capa, datos }
}

module.exports = { MAX_MAPAS, encendido, listar, activo, crear, actualizar, borrar, activar, colocar, quitar, pintar }
