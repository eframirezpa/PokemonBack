// Mapas de combate (plan-mapas-combate.md). Etapa 1: biblioteca de mapas de la
// partida, cuál está puesto en la mesa y dónde está cada token.
//
// Todo esto solo existe para las partidas con partida_mapas encendido; quién
// puede llamar a qué lo decide mapa.controller.js.
const { query, SCHEMA } = require('../config/db')
const {
  sanearCalibracion, cabe, ladoDeTalla, dimensiones, leerCapa, escribirCapa, capaEntera, pintarCapa, huellaEnCapa,
  velocidadFt, claveTurno, alcance, seSolapan, distanciaFt, MODOS_AEREOS, MODOS_AGUA, TERRENOS, velocidades, piesDeTurno, casillasEntre, lineaLibre, sanearFiguras,
} = require('../lib/mapa')

// Hasta dónde se puede invocar un Pokémon desde su entrenador, en pies
const RANGO_INVOCAR = 30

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

/**
 * `vel` es la velocidad base en pies (sin la mitad de Paralizado, que cada
 * pantalla aplica con los estados que ve); `usado` y `turno`, los pies gastados
 * y en qué turno de la iniciativa; `prev`, si hay un movimiento que deshacer.
 */
const tokenDeFila = (f) => {
  const tipo = f.id_personaje != null ? 'personaje' : f.id_personaje_pokemon != null ? 'pokemon' : 'campo'
  const vels = tipo === 'personaje' ? velocidades([['walking', f.pj_vel]])
    : tipo === 'pokemon' ? velocidades([[f.pp_n1, f.pp_v1], [f.pp_n2, f.pp_v2], [f.pp_n3, f.pp_v3], [f.pp_n4, f.pp_v4]])
    : f.id_master_npc != null ? velocidades([['walking', f.npc_vel]])
    : velocidades([[f.mp_n1, f.mp_v1], [f.mp_n2, f.mp_v2], [f.mp_n3, f.mp_v3], [f.mp_n4, f.mp_v4]])
  const vel = velocidadFt(vels.map(v => v.ft))
  return {
    // vels: con qué modos se mueve; corrio: si corrió en el turno `turno` (ese turno va el doble)
    vels, corrio: f.token_mov_corrio === 1, diag: f.token_mov_diag || 0,
    // retiro: se retiró (Disengage) en el turno `turno`; reac: lo del DM, la ronda en la que gastó la reacción
    retiro: f.token_mov_retiro === 1, reac: f.token_reac_ciclo ?? null,
    id: f.id_mapa_token, tipo, ref: f[COLUMNA[tipo]], col: f.token_col, fila: f.token_fila, lado: f.token_lado,
    vel, usado: f.token_mov_usado, turno: f.token_mov_turno, prev: f.token_prev != null,
  }
}
// Estados de la criatura del token: Paralizado va a la mitad; Dormido, Congelado
// y Paralizado sin poder actuar (sacó 1) no se mueven
const estadosDe = (f) => String(f.pj_est || f.pp_est || f.campo_est || '').split(',').map(s => s.trim())
const paralizado = (f) => estadosDe(f).includes('paralizado')
const derribado = (f) => estadosDe(f).includes('derribado')
// La ronda de reacciones de lo del DM: la recupera al empezar su turno
const cicloDm = (ini) => {
  const d = (ini?.participantes || []).findIndex(p => p.es_master)
  const r = Number(ini?.ronda) || 1
  return d >= 0 && (Number(ini?.turno) || 0) < d ? r - 1 : r
}
const inmovil = (f) => {
  const cs = estadosDe(f)
  return cs.includes('dormido') || cs.includes('congelado')
    || (cs.includes('paralizado') && !!(f.pj_meta || f.pp_meta || f.campo_meta)?.paralizado?.incapacitado)
}

/** Los tokens de un mapa con la velocidad y los estados de su criatura. `extra`: más condiciones (sobre t) */
const leerTokens = async (id_mapa, extra = '', params = []) => {
  const { rows } = await query(
    `SELECT t.id_mapa_token, t.id_personaje, t.id_personaje_pokemon, t.id_campo, t.token_col, t.token_fila, t.token_lado,
            t.token_mov_usado, t.token_mov_turno, t.token_prev, t.token_mov_corrio, t.token_mov_retiro, t.token_mov_diag, t.token_reac_ciclo,
            p.personaje_speed AS pj_vel, p.personaje_estados AS pj_est, p.personaje_estados_meta AS pj_meta,
            pp.personaje_pokemon_speed1_name AS pp_n1, pp.personaje_pokemon_speed2_name AS pp_n2,
            pp.personaje_pokemon_speed3_name AS pp_n3, pp.personaje_pokemon_speed4_name AS pp_n4,
            pp.personaje_pokemon_estados_meta AS pp_meta, c.campo_estados_meta AS campo_meta,
            mp.personaje_pokemon_speed1_name AS mp_n1, mp.personaje_pokemon_speed2_name AS mp_n2,
            mp.personaje_pokemon_speed3_name AS mp_n3, mp.personaje_pokemon_speed4_name AS mp_n4,
            pp.personaje_pokemon_speed1_value AS pp_v1, pp.personaje_pokemon_speed2_value AS pp_v2,
            pp.personaje_pokemon_speed3_value AS pp_v3, pp.personaje_pokemon_speed4_value AS pp_v4,
            pp.personaje_pokemon_estados AS pp_est, pp.personaje_pokemon_is_in_game AS pp_juego, pp.id_personaje AS pp_dueno,
            c.id_master_npc, c.campo_estados AS campo_est, mn.master_npc_speed AS npc_vel,
            mp.personaje_pokemon_speed1_value AS mp_v1, mp.personaje_pokemon_speed2_value AS mp_v2,
            mp.personaje_pokemon_speed3_value AS mp_v3, mp.personaje_pokemon_speed4_value AS mp_v4
       FROM ${TT} t
       LEFT JOIN ${TP} p ON p.id_personaje = t.id_personaje
       LEFT JOIN ${TPP} pp ON pp.id_personaje_pokemon = t.id_personaje_pokemon
       LEFT JOIN ${TMC} c ON c.id_campo = t.id_campo
       LEFT JOIN ${TMP} mp ON mp.id_master_pokemon = c.id_master_pokemon
       LEFT JOIN ${TMN} mn ON mn.id_master_npc = c.id_master_npc
      WHERE t.id_mapa = $1 ${extra} ORDER BY t.id_mapa_token`, [id_mapa, ...params])
  return rows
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
            m.mapa_celda_px, m.mapa_offset_x, m.mapa_offset_y, m.mapa_ft_celda, m.mapa_niebla, m.mapa_zonas, m.mapa_dificil, m.mapa_muro, m.mapa_agua, m.mapa_peligro, m.mapa_cobertura, m.mapa_abismo, m.mapa_figuras, pa.partida_mapa_visible
       FROM ${TPA} pa JOIN ${TM} m ON m.id_mapa = pa.id_mapa_activo
      WHERE pa.id_partida = $1`, [id_partida])
  const mapa = mapaDeFila(rows[0])
  // Mientras el DM lo prepara (oculto), para los demás no hay mapa
  const visible = !!rows[0]?.partida_mapa_visible
  if (!mapa || (!esDm && !visible)) return { mapa: null, tokens: [] }
  const { cols, filas } = dimensiones(mapa)
  // Pasan por leerCapa: lo guardado para otro tamaño de tablero no vale
  const bitsNiebla = leerCapa(rows[0].mapa_niebla, cols, filas)
  // Niebla inviolable (etapa 7): al jugador no le llega nada de lo que está tapado.
  // De cada terreno (difícil, muros, agua, peligro, cobertura, abismo), solo lo que cae en lo revelado.
  const capas = { niebla: escribirCapa(bitsNiebla) }
  for (const t of TERRENOS) {
    let bits = leerCapa(rows[0][`mapa_${t}`], cols, filas)
    if (!esDm && bits) bits = bitsNiebla ? bits.map((b, i) => b & bitsNiebla[i]) : null
    if (bits && !bits.some(b => b !== 0)) bits = null
    capas[t] = escribirCapa(bits)
  }
  // Las zonas prohibidas, solo al DM
  if (esDm) capas.zonas = escribirCapa(leerCapa(rows[0].mapa_zonas, cols, filas))
  // Figuras del DM: al jugador, solo las que tocan algo revelado
  const figuras = (sanearFiguras(rows[0].mapa_figuras, cols, filas) || [])
    .filter(g => esDm || [...Array(g.alto).keys()].some(df => [...Array(g.ancho).keys()].some(dc => huellaEnCapa(bitsNiebla, cols, g.col + dc, g.fila + df, 1, true))))
  let todos = await leerTokens(mapa.id)
  // Un Pokémon regresado a su pokébola ya no está en el mapa: su ficha se va (al invocarlo se vuelve a colocar)
  const guardados = todos.filter(t => t.id_personaje_pokemon != null && t.pp_juego !== true)
  if (guardados.length) {
    await query(`DELETE FROM ${TT} WHERE id_mapa_token = ANY($1::int[])`, [guardados.map(t => t.id_mapa_token)])
    todos = todos.filter(t => !guardados.includes(t))
  }
  // …y de lo del DM, solo lo que pisa alguna casilla revelada (los jugadores y sus Pokémon se ven siempre)
  const filasTokens = esDm ? todos
    : todos.filter(t => t.id_campo == null || huellaEnCapa(bitsNiebla, cols, t.token_col, t.token_fila, t.token_lado, false))
  return { mapa, visible, tokens: filasTokens.map(tokenDeFila), filasTokens, figuras, ...capas }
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
    await query(`UPDATE ${TM} SET mapa_niebla = NULL, mapa_zonas = NULL, mapa_dificil = NULL, mapa_muro = NULL, mapa_agua = NULL, mapa_peligro = NULL, mapa_cobertura = NULL, mapa_abismo = NULL, mapa_figuras = NULL WHERE id_mapa = $1`, [id_mapa])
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

/** Pone un mapa en la mesa, o lo quita con null. Los tokens del mapa se conservan. Entra oculto: el DM lo muestra cuando esté listo. */
const activar = async (id_partida, id_mapa) => {
  if (id_mapa == null) {
    await query(`UPDATE ${TPA} SET id_mapa_activo = NULL, partida_mapa_visible = false, updated_at = now() WHERE id_partida = $1`, [id_partida])
    return { ok: true }
  }
  // El mapa tiene que ser de esta partida: sale del propio UPDATE
  const { rows } = await query(
    `UPDATE ${TPA} pa SET id_mapa_activo = m.id_mapa, partida_mapa_visible = false, updated_at = now()
       FROM ${TM} m
      WHERE pa.id_partida = $1 AND m.id_mapa = $2 AND m.id_partida = pa.id_partida
      RETURNING m.id_mapa`, [id_partida, id_mapa])
  return rows.length ? { ok: true } : { error: 'notfound' }
}

/** El DM muestra u oculta a la mesa el mapa que tiene puesto */
const mostrar = async (id_partida, visible) => {
  const { rows } = await query(
    `UPDATE ${TPA} SET partida_mapa_visible = $2, updated_at = now()
      WHERE id_partida = $1 AND id_mapa_activo IS NOT NULL RETURNING id_partida`, [id_partida, !!visible])
  return rows.length ? { ok: true } : { error: 'sinmapa' }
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
      `SELECT up.user_id, pp.id_personaje, pk.pokemon_size AS talla FROM ${TPP} pp
         JOIN ${TP} p ON p.id_personaje = pp.id_personaje
         JOIN ${TUP} up ON up.id_usuarios_partida = p.id_usuario_partida
         LEFT JOIN ${TPK} pk ON pk.pokemon_id = pp.id_pokemon
        WHERE pp.id_personaje_pokemon = $1 AND up.id_partida = $2`, [ref, id_partida])
    return rows[0] ? { user_id: rows[0].user_id, lado: ladoDeTalla(rows[0].talla), id_personaje: rows[0].id_personaje } : null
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
 *
 * Siempre: que quepa en el mapa y no termine encima de nadie. Un jugador,
 * además, solo por lo revelado y fuera de las zonas prohibidas.
 *
 * En combate (iniciativa activa) quien participa solo mueve en su turno y
 * hasta donde le alcance la velocidad: se cuenta el camino más corto, que
 * puede pasar por sus compañeros pero no por lo del DM, y el gasto se acumula
 * en el token mientras dure el turno. Colocar por primera vez no gasta. Quien
 * no está en la iniciativa se mueve libre. El DM mueve lo que quiera; a lo
 * suyo, en su turno, se le anota el gasto (sin frenarlo) para que lo vea.
 */
const colocar = async (id_partida, user_id, esDm, { tipo, ref, col, fila, modo = null }) => {
  const columna = COLUMNA[tipo]
  const id = Number(ref), c = Number(col), f = Number(fila)
  if (!columna || !Number.isInteger(id)) return { error: 'datos' }
  const { mapa, visible, niebla, zonas, dificil, muro, agua, peligro, abismo, filasTokens } = await activo(id_partida, true)
  if (!mapa || (!esDm && !visible)) return { error: 'sinmapa' }
  const dueno = await duenoDe(id_partida, tipo, id)
  if (!puedeMover(dueno, user_id, esDm)) return { error: 'permiso' }
  const lado = dueno.lado
  if (!cabe(mapa, c, f, lado)) return { error: 'fuera' }
  const { cols, filas } = dimensiones(mapa)
  const bitsNiebla = leerCapa(niebla, cols, filas), bitsZonas = leerCapa(zonas, cols, filas)
  const bitsMuro = leerCapa(muro, cols, filas), bitsAbismo = leerCapa(abismo, cols, filas)
  // Un jugador solo se mueve por lo revelado y fuera de las zonas prohibidas. El DM, por donde quiera.
  if (!esDm) {
    if (!huellaEnCapa(bitsNiebla, cols, c, f, lado, true)) return { error: 'niebla' }
    if (huellaEnCapa(bitsZonas, cols, c, f, lado, false)) return { error: 'zona' }
    if (huellaEnCapa(bitsMuro, cols, c, f, lado, false)) return { error: 'muro' }
  }
  const propio = filasTokens.find(t => t[columna] === id) || null
  // Abismo: un jugador solo puede quedar encima si lo suyo vuela (en combate, además, moviéndose por el aire: más abajo)
  if (!esDm && huellaEnCapa(bitsAbismo, cols, c, f, lado, false)) {
    const vuela = propio ? tokenDeFila(propio).vels.some(v => MODOS_AEREOS.includes(v.modo)) : false
    if (!vuela) return { error: 'abismo' }
  }
  // A los jugadores (y a sus Pokémon) los coloca cada uno; el DM solo los corrige una vez puestos
  if (esDm && !propio && tipo !== 'campo') return { error: 'soloJugador' }
  const otros = filasTokens.filter(t => t !== propio).map(t => {
    const tk = tokenDeFila(t)
    return { tipo: tk.tipo, ref: tk.ref, col: t.token_col, fila: t.token_fila, lado: t.token_lado, delDm: t.id_campo != null, reac: t.token_reac_ciclo }
  })
  if (otros.some(o => seSolapan({ col: c, fila: f, lado }, o))) return { error: 'ocupada' }
  // Invocar: el Pokémon aparece cerca de su entrenador (que ya tiene que estar en el mapa) y a su vista
  if (!esDm && tipo === 'pokemon' && !propio) {
    const ent = filasTokens.find(t => t.id_personaje === dueno.id_personaje)
    if (!ent) return { error: 'sinentrenador' }
    const a = { col: ent.token_col, fila: ent.token_fila, lado: ent.token_lado }, b = { col: c, fila: f, lado }
    if (casillasEntre(a, b) * (mapa.ftCelda || 5) > RANGO_INVOCAR || !lineaLibre(bitsMuro, cols, a, b)) return { error: 'lejosentrenador' }
  }

  // ── Movimiento por turno ──
  const { rows: pa } = await query(`SELECT iniciativa FROM ${TPA} WHERE id_partida = $1`, [id_partida])
  const ini = pa[0]?.iniciativa?.estado === 'activa' ? pa[0].iniciativa : null
  const turno = ini ? claveTurno(ini) : null
  const enTurno = ini ? (ini.participantes || [])[Number(ini.turno) || 0] : null
  const llevaba = propio && propio.token_mov_turno === turno ? propio.token_mov_usado : 0
  let usado = llevaba
  // Diagonales 5-10-5: si la próxima diagonal de este turno ya cuesta el doble
  let diag = propio && propio.token_mov_turno === turno ? propio.token_mov_diag : 0
  if (ini && propio && !esDm && (ini.participantes || []).some(p => !p.es_master && Number(p.user_id) === Number(user_id))) {
    if (!enTurno || enTurno.es_master || Number(enTurno.user_id) !== Number(user_id)) return { error: 'turno' }
    if (inmovil(propio)) return { error: 'inmovil' }
    if (derribado(propio)) return { error: 'derribado' }
    // Con qué modo se mueve (caminar, volar…): lo ya recorrido este turno se descuenta del que elija
    const tk = tokenDeFila(propio)
    const vel = piesDeTurno(tk.vels, modo, { mitad: paralizado(propio), corrio: tk.corrio && propio.token_mov_turno === turno })
    const ft = mapa.ftCelda || 5
    const usa = tk.vels.find(v => v.modo === modo) || tk.vels.reduce((a, b) => (b.ft > (a?.ft ?? 0) ? b : a), null)
    const aereo = MODOS_AEREOS.includes(usa?.modo)
    const bitsDificil = aereo ? null : leerCapa(dificil, cols, filas)
    // El agua cuesta el doble a quien no nada ni vuela
    const bitsAgua = MODOS_AGUA.includes(usa?.modo) ? null : leerCapa(agua, cols, filas)
    if (!aereo && huellaEnCapa(bitsAbismo, cols, c, f, lado, false)) return { error: 'abismo' }
    const desde = { col: propio.token_col, fila: propio.token_fila }
    // Los del otro bando cortan el paso, salvo a quien va por el aire (que pasa por encima de todos)
    const enemigos = MODOS_AEREOS.includes(usa?.modo) ? [] : otros.filter(o => o.delDm)
    const par = new Uint8Array(cols * filas)
    const dist = alcance({
      cols, filas, desde, max: Math.floor(Math.max(0, vel - llevaba) / ft), diag, par,
      paso: (x, y) => cabe(mapa, x, y, lado) && huellaEnCapa(bitsNiebla, cols, x, y, lado, true)
        && !huellaEnCapa(bitsZonas, cols, x, y, lado, false) && !huellaEnCapa(bitsMuro, cols, x, y, lado, false)
        && (aereo || !huellaEnCapa(bitsAbismo, cols, x, y, lado, false))
        && !enemigos.some(o => seSolapan({ col: x, fila: y, lado }, o)),
      // Terreno difícil: entrar cuesta el doble (basta con que lo pise una casilla de la huella)
      costo: bitsDificil || bitsAgua
        ? (x, y) => (huellaEnCapa(bitsDificil, cols, x, y, lado, false) || huellaEnCapa(bitsAgua, cols, x, y, lado, false) ? 2 : 1) : null,
    })
    const pasos = dist[f * cols + c]
    if (pasos < 0) return { error: 'lejos' }
    usado = llevaba + pasos * ft
    diag = par[f * cols + c]
  } else if (ini && propio && esDm && tipo === 'campo' && enTurno?.es_master) {
    usado = llevaba + distanciaFt({ col: propio.token_col, fila: propio.token_fila }, { col: c, fila: f }, mapa.ftCelda || 5)
  }
  // Ataque de oportunidad: los del otro bando que tenía pegados y de los que se
  // aleja, lo mueva quien lo mueva (en la mesa el DM a veces mueve por un jugador).
  // Solo se avisa: decidir si atacan, y gastar la reacción, es cosa de cada pantalla.
  let oportunidad = []
  // Quien se retiró este turno (Disengage) no provoca
  const seRetiro = !!propio && propio.token_mov_retiro === 1 && propio.token_mov_turno === turno
  if (ini && propio && !seRetiro) {
    const ciclo = cicloDm(ini)
    const pegado = (pos, o) => seSolapan({ col: pos.col - 1, fila: pos.fila - 1, lado: lado + 2 }, o)
    const antes = { col: propio.token_col, fila: propio.token_fila }, ahora = { col: c, fila: f }
    oportunidad = otros.filter(o => o.delDm !== (tipo === 'campo') && pegado(antes, o) && !pegado(ahora, o))
      // Lo que el jugador no ve (bajo la niebla) no se le nombra: no le da el aviso
      .filter(o => esDm || !o.delDm || huellaEnCapa(bitsNiebla, cols, o.col, o.fila, o.lado, false))
      // Lo del DM tiene una reacción por ronda
      .filter(o => !o.delDm || o.reac !== ciclo)
      .map(o => ({ tipo: o.tipo, ref: o.ref }))
  }
  const prev = propio ? JSON.stringify({ col: propio.token_col, fila: propio.token_fila, usado: propio.token_mov_usado, turno: propio.token_mov_turno }) : null

  await query(
    `INSERT INTO ${TT} AS tk (id_mapa, ${columna}, token_col, token_fila, token_lado, token_mov_usado, token_mov_turno, token_prev, token_mov_diag)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (id_mapa, ${columna}) WHERE ${columna} IS NOT NULL
     DO UPDATE SET token_col = EXCLUDED.token_col, token_fila = EXCLUDED.token_fila, token_lado = EXCLUDED.token_lado,
                   token_mov_usado = EXCLUDED.token_mov_usado, token_mov_turno = EXCLUDED.token_mov_turno,
                   -- Haber corrido vale solo para su turno
                   token_mov_corrio = CASE WHEN tk.token_mov_turno IS NOT DISTINCT FROM EXCLUDED.token_mov_turno THEN tk.token_mov_corrio ELSE 0 END,
                   token_mov_retiro = CASE WHEN tk.token_mov_turno IS NOT DISTINCT FROM EXCLUDED.token_mov_turno THEN tk.token_mov_retiro ELSE 0 END,
                   token_mov_diag = EXCLUDED.token_mov_diag,
                   token_prev = EXCLUDED.token_prev, updated_at = now()`,
    [mapa.id, id, c, f, lado, usado, turno, prev, diag])
  const [fila1] = await leerTokens(mapa.id, `AND t.${columna} = $2`, [id])
  // Terreno peligroso: se avisa al entrar (venía de fuera); el daño lo decide y lo aplica el DM
  const bitsPeligro = leerCapa(peligro, cols, filas)
  const entraPeligro = huellaEnCapa(bitsPeligro, cols, c, f, lado, false)
    && !(propio && huellaEnCapa(bitsPeligro, cols, propio.token_col, propio.token_fila, lado, false))
  return { token: tokenDeFila(fila1), oportunidad, peligro: entraPeligro }
}

/**
 * Correr (Dash) o retirarse (Disengage): vale para el turno en curso. Corriendo
 * el token se mueve el doble; retirándose no provoca ataques de oportunidad.
 * Solo en combate y, si no es el DM, en el turno de su dueño. La casilla de
 * acción la marca su pantalla.
 */
const MARCAS = { corrio: 'token_mov_corrio', retiro: 'token_mov_retiro' }
const marcar = async (id_partida, user_id, esDm, { tipo, ref }, que) => {
  const columna = COLUMNA[tipo], marca = MARCAS[que]
  const id = Number(ref)
  if (!columna || !marca || !Number.isInteger(id)) return { error: 'datos' }
  const { mapa, visible, filasTokens } = await activo(id_partida, true)
  if (!mapa || (!esDm && !visible)) return { error: 'sinmapa' }
  if (!puedeMover(await duenoDe(id_partida, tipo, id), user_id, esDm)) return { error: 'permiso' }
  const propio = filasTokens.find(t => t[columna] === id)
  if (!propio) return { error: 'datos' }
  const { rows: pa } = await query(`SELECT iniciativa FROM ${TPA} WHERE id_partida = $1`, [id_partida])
  const ini = pa[0]?.iniciativa?.estado === 'activa' ? pa[0].iniciativa : null
  if (!ini) return { error: 'sincombate' }
  const enTurno = (ini.participantes || [])[Number(ini.turno) || 0]
  if (!esDm && (!enTurno || enTurno.es_master || Number(enTurno.user_id) !== Number(user_id))) return { error: 'turno' }
  const turno = claveTurno(ini)
  const mismo = propio.token_mov_turno === turno
  if (mismo && propio[marca] === 1) return { error: que === 'corrio' ? 'yacorrio' : 'yaretiro' }
  // Turno nuevo: lo del anterior (gasto, haber corrido o haberse retirado, diagonales) ya no cuenta
  await query(
    `UPDATE ${TT} SET token_mov_corrio = $4, token_mov_retiro = $5, token_mov_diag = $6, token_mov_turno = $2, token_mov_usado = $3, updated_at = now()
      WHERE id_mapa_token = $1`,
    [propio.id_mapa_token, turno, mismo ? propio.token_mov_usado : 0,
      que === 'corrio' ? 1 : mismo ? propio.token_mov_corrio : 0,
      que === 'retiro' ? 1 : mismo ? propio.token_mov_retiro : 0,
      mismo ? propio.token_mov_diag : 0])
  const [fila1] = await leerTokens(mapa.id, `AND t.${columna} = $2`, [id])
  return { token: tokenDeFila(fila1) }
}
const correr = (id_partida, user_id, esDm, datos) => marcar(id_partida, user_id, esDm, datos, 'corrio')
const retirarse = (id_partida, user_id, esDm, datos) => marcar(id_partida, user_id, esDm, datos, 'retiro')

/**
 * Levantarse de Derribado: cuesta la mitad de la velocidad. Aquí solo se cobra
 * el movimiento (en combate); el estado lo quita la pantalla de quien se levanta.
 */
const levantarse = async (id_partida, user_id, esDm, { tipo, ref }) => {
  const columna = COLUMNA[tipo]
  const id = Number(ref)
  if (!columna || !Number.isInteger(id)) return { error: 'datos' }
  const { mapa, visible, filasTokens } = await activo(id_partida, true)
  if (!mapa || (!esDm && !visible)) return { error: 'sinmapa' }
  if (!puedeMover(await duenoDe(id_partida, tipo, id), user_id, esDm)) return { error: 'permiso' }
  const propio = filasTokens.find(t => t[columna] === id)
  if (!propio) return { error: 'datos' }
  const { rows: pa } = await query(`SELECT iniciativa FROM ${TPA} WHERE id_partida = $1`, [id_partida])
  const ini = pa[0]?.iniciativa?.estado === 'activa' ? pa[0].iniciativa : null
  if (!ini) return { token: tokenDeFila(propio) }   // fuera de combate no cuesta nada
  const enTurno = (ini.participantes || [])[Number(ini.turno) || 0]
  if (!esDm && (!enTurno || enTurno.es_master || Number(enTurno.user_id) !== Number(user_id))) return { error: 'turno' }
  if (inmovil(propio)) return { error: 'inmovil' }
  const turno = claveTurno(ini)
  const mismo = propio.token_mov_turno === turno
  const tk = tokenDeFila(propio)
  const vel = piesDeTurno(tk.vels, null, { mitad: paralizado(propio), corrio: tk.corrio && mismo })
  const base = piesDeTurno(tk.vels, null, { mitad: paralizado(propio) })
  const llevaba = mismo ? propio.token_mov_usado : 0
  const cuesta = Math.floor(base / 2)
  if (!esDm && vel - llevaba < cuesta) return { error: 'sinmov' }
  await query(
    `UPDATE ${TT} SET token_mov_usado = $3, token_mov_turno = $2,
                      token_mov_corrio = $4, token_mov_retiro = $5, token_mov_diag = $6, updated_at = now()
      WHERE id_mapa_token = $1`,
    [propio.id_mapa_token, turno, llevaba + cuesta, mismo ? propio.token_mov_corrio : 0, mismo ? propio.token_mov_retiro : 0, mismo ? propio.token_mov_diag : 0])
  const [fila1] = await leerTokens(mapa.id, `AND t.${columna} = $2`, [id])
  return { token: tokenDeFila(fila1) }
}

/** El DM gasta la reacción de una criatura suya (su ataque de oportunidad de la ronda) */
const reaccionar = async (id_partida, { ref }) => {
  const id = Number(ref)
  if (!Number.isInteger(id)) return { error: 'datos' }
  const { mapa, filasTokens } = await activo(id_partida, true)
  if (!mapa) return { error: 'sinmapa' }
  const propio = filasTokens.find(t => t.id_campo === id)
  if (!propio) return { error: 'datos' }
  const { rows: pa } = await query(`SELECT iniciativa FROM ${TPA} WHERE id_partida = $1`, [id_partida])
  const ini = pa[0]?.iniciativa?.estado === 'activa' ? pa[0].iniciativa : null
  if (!ini) return { error: 'sincombate' }
  await query(`UPDATE ${TT} SET token_reac_ciclo = $2, updated_at = now() WHERE id_mapa_token = $1`, [propio.id_mapa_token, cicloDm(ini)])
  const [fila1] = await leerTokens(mapa.id, 'AND t.id_campo = $2', [id])
  return { token: tokenDeFila(fila1) }
}

/** El DM deshace el último movimiento de un token: vuelve a donde estaba y recupera lo gastado */
const deshacer = async (id_partida, { tipo, ref }) => {
  const columna = COLUMNA[tipo]
  const id = Number(ref)
  if (!columna || !Number.isInteger(id)) return { error: 'datos' }
  const { mapa, filasTokens } = await activo(id_partida, true)
  if (!mapa) return { error: 'sinmapa' }
  const propio = filasTokens.find(t => t[columna] === id)
  const p = propio?.token_prev
  if (!p) return { error: 'nada' }
  if (!cabe(mapa, p.col, p.fila, propio.token_lado)) return { error: 'fuera' }
  if (filasTokens.some(t => t !== propio && seSolapan({ col: p.col, fila: p.fila, lado: propio.token_lado }, { col: t.token_col, fila: t.token_fila, lado: t.token_lado }))) return { error: 'ocupada' }
  await query(
    `UPDATE ${TT} SET token_col = $2, token_fila = $3, token_mov_usado = $4, token_mov_turno = $5, token_prev = NULL, updated_at = now()
      WHERE id_mapa_token = $1`, [propio.id_mapa_token, p.col, p.fila, Number(p.usado) || 0, p.turno ?? null])
  const [fila1] = await leerTokens(mapa.id, `AND t.${columna} = $2`, [id])
  return { token: tokenDeFila(fila1) }
}

/** Saca un token del mapa (la criatura vuelve a la bandeja de sin colocar). Un jugador, solo fuera de combate */
const quitar = async (id_partida, user_id, esDm, { tipo, ref }) => {
  const columna = COLUMNA[tipo]
  const id = Number(ref)
  if (!columna || !Number.isInteger(id)) return { error: 'datos' }
  const { mapa } = await activo(id_partida, esDm)
  if (!mapa) return { error: 'sinmapa' }
  if (!puedeMover(await duenoDe(id_partida, tipo, id), user_id, esDm)) return { error: 'permiso' }
  // En medio de la iniciativa nadie se saca del mapa (ni saca a su Pokémon): solo el DM
  if (!esDm) {
    const { rows: pa } = await query(`SELECT iniciativa FROM ${TPA} WHERE id_partida = $1`, [id_partida])
    if (pa[0]?.iniciativa?.estado === 'activa') return { error: 'encombate' }
  }
  await query(`DELETE FROM ${TT} WHERE id_mapa = $1 AND ${columna} = $2`, [mapa.id, id])
  return { ok: true }
}

/** El DM deja la lista de figuras del mapa puesto en la mesa (la lista entera cada vez) */
const dibujar = async (id_partida, { figuras }) => {
  const { rows } = await query(
    `SELECT m.id_mapa, m.mapa_ancho_px, m.mapa_alto_px, m.mapa_celda_px, m.mapa_offset_x, m.mapa_offset_y
       FROM ${TPA} pa JOIN ${TM} m ON m.id_mapa = pa.id_mapa_activo WHERE pa.id_partida = $1`, [id_partida])
  if (!rows[0]) return { error: 'sinmapa' }
  const { cols, filas } = dimensiones({
    ancho: rows[0].mapa_ancho_px, alto: rows[0].mapa_alto_px, celda: Number(rows[0].mapa_celda_px),
    offsetX: Number(rows[0].mapa_offset_x), offsetY: Number(rows[0].mapa_offset_y),
  })
  const lista = sanearFiguras(figuras, cols, filas)
  await query(`UPDATE ${TM} SET mapa_figuras = $2::jsonb, updated_at = now() WHERE id_mapa = $1`, [rows[0].id_mapa, lista ? JSON.stringify(lista) : null])
  return { mapa: rows[0].id_mapa, figuras: lista || [] }
}

const COLUMNA_CAPA = { niebla: 'mapa_niebla', zonas: 'mapa_zonas', ...Object.fromEntries(TERRENOS.map(t => [t, `mapa_${t}`])) }

/**
 * El DM pinta una capa del mapa puesto en la mesa.
 *   capa  → 'niebla' (valor true = revelar), 'zonas' (true = prohibir) o 'dificil' (true = terreno difícil)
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

/**
 * Un Pokémon vuelve a su pokébola (o se cambia por otro): sus fichas se van del mapa, para que al
 * invocarlo de nuevo haya que colocarlo cerca del entrenador y no reaparezca donde estaba.
 * `salvo`: el que queda en juego (null = se regresan todos los del personaje).
 * `validar`: en el mapa puesto en la mesa solo se le puede regresar a RANGO_INVOCAR pies o menos
 * de su entrenador y a su vista (como al invocarlo). El DM no tiene ese límite.
 * @returns { quitados: [{ mapa, ref }] } o { error: 'lejosregresar' }
 */
const regresar = async (id_personaje, salvo = null, validar = true) => {
  const { rows } = await query(
    `SELECT t.id_mapa_token, t.id_mapa, t.id_personaje_pokemon, t.token_col, t.token_fila, t.token_lado,
            m.mapa_ancho_px, m.mapa_alto_px, m.mapa_celda_px, m.mapa_offset_x, m.mapa_offset_y, m.mapa_ft_celda, m.mapa_muro,
            (pa.id_partida IS NOT NULL) AS puesto,
            e.token_col AS e_col, e.token_fila AS e_fila, e.token_lado AS e_lado
       FROM ${TT} t
       JOIN ${TPP} pp ON pp.id_personaje_pokemon = t.id_personaje_pokemon
       JOIN ${TM} m ON m.id_mapa = t.id_mapa
       LEFT JOIN ${TPA} pa ON pa.id_mapa_activo = t.id_mapa AND pa.partida_mapa_visible = true
       LEFT JOIN ${TT} e ON e.id_mapa = t.id_mapa AND e.id_personaje = pp.id_personaje
      WHERE pp.id_personaje = $1 AND ($2::int IS NULL OR t.id_personaje_pokemon <> $2)`,
    [id_personaje, salvo])
    // Sin las tablas de mapas (base sin migrar) esto no puede tumbar el invocar de siempre
    .catch(e => { if (e.code === '42P01' || e.code === '42703') return { rows: [] }; throw e })
  if (!rows.length) return { quitados: [] }
  if (validar) {
    for (const f of rows) {
      // Sin entrenador en ese mapa (o en un mapa que no está en la mesa) no hay distancia que medir
      if (!f.puesto || f.e_col == null) continue
      const { cols, filas } = dimensiones({ ancho: f.mapa_ancho_px, alto: f.mapa_alto_px, celda: Number(f.mapa_celda_px), offsetX: Number(f.mapa_offset_x), offsetY: Number(f.mapa_offset_y) })
      const a = { col: f.e_col, fila: f.e_fila, lado: f.e_lado }, b = { col: f.token_col, fila: f.token_fila, lado: f.token_lado }
      if (casillasEntre(a, b) * (f.mapa_ft_celda || 5) > RANGO_INVOCAR || !lineaLibre(leerCapa(f.mapa_muro, cols, filas), cols, a, b)) return { error: 'lejosregresar' }
    }
  }
  await query(`DELETE FROM ${TT} WHERE id_mapa_token = ANY($1::int[])`, [rows.map(f => f.id_mapa_token)])
  return { quitados: rows.map(f => ({ mapa: f.id_mapa, ref: f.id_personaje_pokemon })) }
}

module.exports = { regresar, MAX_MAPAS, encendido, listar, activo, crear, actualizar, borrar, activar, mostrar, colocar, correr, retirarse, levantarse, reaccionar, quitar, pintar, dibujar, deshacer, RANGO_INVOCAR }
