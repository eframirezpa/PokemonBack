// Mapas de combate contra la base de pruebas (npm run test:db): el interruptor
// oculto, la biblioteca del DM, y quién puede mover qué.
process.env.DB_NAME = 'pokemondnd_test'
process.env.DB_POOL_MAX = '4'

const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')

let db, server, base, disponible = true
const ids = {}, tokens = {}
const S = () => `"${db.SCHEMA}"`
const uno = async (sql, params) => (await db.query(sql, params)).rows[0]
const pedir = async (quien, metodo, ruta, body) => {
  const res = await fetch(base + ruta, {
    method: metodo,
    headers: { Authorization: `Bearer ${tokens[quien]}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, json: res.status === 204 ? null : await res.json().catch(() => null) }
}
const IMG = () => `/mapas/${ids.A}/prueba.png`
const nuevoMapa = (extra = {}) => ({ nombre: 'Bosque', imagen: IMG(), ancho: 1000, alto: 500, celda: 50, ...extra })

before(async () => {
  try {
    db = require('../../src/config/db')
    // Base de pruebas anterior a los mapas: npm run test:db
    await db.query(`SELECT 1 FROM ${S()}.mapa_token LIMIT 1`)
    ids.especie = (await uno(`SELECT pokemon_id FROM ${S()}.pokemon ORDER BY 1 LIMIT 1`)).pokemon_id
  } catch { disponible = false; return }
  const app = require('../../src/app')
  const { JWT_SECRET } = require('../../src/config/jwt')
  const sufijo = `m${Date.now()}`
  const rol = async (n) => (await uno(`SELECT role_id FROM ${S()}.roles WHERE role_name = $1`, [n])).role_id
  const usuario = async (clave, r) => {
    const u = await uno(`INSERT INTO ${S()}.usuarios (user_name, user_password, role_id) VALUES ($1, 'x', $2) RETURNING user_id`, [`${sufijo}_${clave}`, await rol(r)])
    ids[clave] = u.user_id
    tokens[clave] = jwt.sign({ user_id: u.user_id, user_name: clave, role: r }, JWT_SECRET, { expiresIn: '1h' })
  }
  const partida = async (dm, mapas) => (await uno(
    `INSERT INTO ${S()}.partida (nombre_partida, owner_partida, partida_mapas) VALUES ($1, $2, $3) RETURNING id_partida`,
    [sufijo, ids[dm], mapas])).id_partida
  const personaje = async (user, id_partida, nombre) => {
    const up = await uno(`INSERT INTO ${S()}.usuarios_partida (user_id, id_partida) VALUES ($1, $2) RETURNING id_usuarios_partida`, [ids[user], id_partida])
    return (await uno(`INSERT INTO ${S()}.personaje (id_usuario_partida, nombre_personaje) VALUES ($1, $2) RETURNING id_personaje`, [up.id_usuarios_partida, nombre])).id_personaje
  }
  await usuario('dm', 'master'); await usuario('dm2', 'master')
  await usuario('t1', 'trainer'); await usuario('t2', 'trainer'); await usuario('fuera', 'trainer')
  ids.A = await partida('dm', true)     // con mapas
  ids.B = await partida('dm', false)    // sin mapas: la de siempre
  ids.P1 = await personaje('t1', ids.A, 'Uno')
  ids.P2 = await personaje('t2', ids.A, 'Dos')
  ids.PB = await personaje('t1', ids.B, 'Uno en B')
  ids.PK1 = (await uno(
    `INSERT INTO ${S()}.personaje_pokemon (id_personaje, id_pokemon, pokemon_hp, pokemon_current_hp, personaje_pokemon_is_in_game)
     VALUES ($1, $2, 10, 10, true) RETURNING id_personaje_pokemon`, [ids.P1, ids.especie])).id_personaje_pokemon
  ids.MP = (await uno(
    `INSERT INTO ${S()}.master_pokemon (id_master, id_pokemon, pokemon_hp, pokemon_current_hp)
     VALUES ($1, $2, 10, 10) RETURNING id_master_pokemon`, [ids.dm, ids.especie])).id_master_pokemon
  ids.C = (await uno(`INSERT INTO ${S()}.master_campo (id_partida, id_master_pokemon) VALUES ($1, $2) RETURNING id_campo`, [ids.A, ids.MP])).id_campo
  await new Promise(r => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}/api`
})
after(async () => {
  if (server) await new Promise(r => server.close(r))
  setTimeout(() => process.exit(0), 200).unref()
})
const caso = (nombre, fn) => test(nombre, async (t) => {
  if (!disponible) return t.skip('sin base de datos de pruebas con mapas (npm run test:db)')
  await fn()
})

caso('sin el interruptor las rutas no existen, ni para el DM', async () => {
  for (const [m, ruta, body] of [
    ['GET', '/mapa'], ['GET', '/mapas'], ['POST', '/mapas', { nombre: 'x' }],
    ['PATCH', '/mapa/activo', { id_mapa: null }], ['PUT', '/mapa/token', { tipo: 'personaje', ref: 1, col: 0, fila: 0 }],
  ]) {
    const r = await pedir('dm', m, `/partida/${ids.B}${ruta}`, body)
    assert.equal(r.status, 404, `${m} ${ruta}`)
    // Idéntico a una ruta que de verdad no existe
    assert.deepEqual(r.json, (await pedir('dm', 'GET', '/esto-no-existe')).json)
  }
})

caso('la sala solo se entera de los mapas si están encendidos', async () => {
  assert.deepEqual((await pedir('t1', 'GET', `/partida/${ids.B}/mapa-pin`)).json, { pin: null })
  assert.deepEqual((await pedir('t1', 'GET', `/partida/${ids.A}/mapa-pin`)).json, { pin: null, mapas: true })
})

caso('la biblioteca es del DM de la partida', async () => {
  assert.equal((await pedir('t1', 'GET', `/partida/${ids.A}/mapas`)).status, 403)
  assert.equal((await pedir('t1', 'POST', `/partida/${ids.A}/mapas`, nuevoMapa())).status, 403)
  assert.equal((await pedir('dm2', 'GET', `/partida/${ids.A}/mapas`)).status, 403)
  assert.equal((await pedir('fuera', 'GET', `/partida/${ids.A}/mapa`)).status, 403)
})

caso('crear: exige cuadrícula válida y una imagen de la carpeta de la partida', async () => {
  assert.equal((await pedir('dm', 'POST', `/partida/${ids.A}/mapas`, nuevoMapa({ imagen: 'https://otro.sitio/x.png' }))).status, 400)
  assert.equal((await pedir('dm', 'POST', `/partida/${ids.A}/mapas`, nuevoMapa({ imagen: `/mapas/${ids.B}/x.png` }))).status, 400)
  assert.equal((await pedir('dm', 'POST', `/partida/${ids.A}/mapas`, nuevoMapa({ celda: 2 }))).status, 400)
  assert.equal((await pedir('dm', 'POST', `/partida/${ids.A}/mapas`, nuevoMapa({ nombre: '  ' }))).status, 400)
  const r = await pedir('dm', 'POST', `/partida/${ids.A}/mapas`, nuevoMapa({ offsetX: 130 }))
  assert.equal(r.status, 201)
  assert.equal(r.json.offsetX, 30)   // menor que una casilla
  assert.equal(r.json.ftCelda, 5)
  ids.M1 = r.json.id
  ids.M2 = (await pedir('dm', 'POST', `/partida/${ids.A}/mapas`, nuevoMapa({ nombre: 'Cueva' }))).json.id
  const lista = (await pedir('dm', 'GET', `/partida/${ids.A}/mapas`)).json
  assert.deepEqual(lista.map(m => m.id), [ids.M2, ids.M1])
})

caso('sin mapa en la mesa no hay dónde mover', async () => {
  assert.deepEqual((await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json, { mapa: null, tokens: [] })
  assert.equal((await pedir('t1', 'PUT', `/partida/${ids.A}/mapa/token`, { tipo: 'personaje', ref: ids.P1, col: 0, fila: 0 })).status, 409)
})

caso('el DM pone el mapa; solo uno suyo', async () => {
  assert.equal((await pedir('t1', 'PATCH', `/partida/${ids.A}/mapa/activo`, { id_mapa: ids.M2 })).status, 403)
  assert.equal((await pedir('dm', 'PATCH', `/partida/${ids.A}/mapa/activo`, { id_mapa: 999999999 })).status, 404)
  const r = await pedir('dm', 'PATCH', `/partida/${ids.A}/mapa/activo`, { id_mapa: ids.M2 })
  assert.equal(r.status, 200)
  assert.equal(r.json.mapa.id, ids.M2)
  // Entra oculto: el DM lo prepara y para los demás sigue sin haber mapa
  assert.equal(r.json.visible, false)
  assert.deepEqual((await pedir('t2', 'GET', `/partida/${ids.A}/mapa`)).json, { mapa: null, tokens: [] })
  assert.equal((await pedir('t1', 'PUT', `/partida/${ids.A}/mapa/token`, { tipo: 'personaje', ref: ids.P1, col: 0, fila: 0 })).status, 409)
  // A los jugadores no los coloca el DM
  assert.equal((await pedir('dm', 'PUT', `/partida/${ids.A}/mapa/token`, { tipo: 'personaje', ref: ids.P1, col: 0, fila: 0 })).status, 409)
  // Mostrarlo es cosa del DM
  assert.equal((await pedir('t1', 'PUT', `/partida/${ids.A}/mapa/visible`, { visible: true })).status, 403)
  assert.deepEqual((await pedir('dm', 'PUT', `/partida/${ids.A}/mapa/visible`, { visible: true })).json, { visible: true })
  assert.equal((await pedir('dm', 'GET', `/partida/${ids.A}/mapa`)).json.visible, true)
  assert.equal((await pedir('t2', 'GET', `/partida/${ids.A}/mapa`)).json.mapa.nombre, 'Cueva')
})

caso('el mapa entra tapado: el jugador no se mueve hasta que el DM revela', async () => {
  const mover = (quien, tipo, ref, col, fila) => pedir(quien, 'PUT', `/partida/${ids.A}/mapa/token`, { tipo, ref, col, fila })
  const pintar = (quien, body) => pedir(quien, 'PUT', `/partida/${ids.A}/mapa/capa`, body)
  assert.equal((await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json.niebla, null)
  assert.equal((await mover('t1', 'personaje', ids.P1, 2, 3)).status, 409)
  // Pintar es cosa del DM, y con datos completos
  assert.equal((await pintar('t1', { capa: 'niebla', valor: true, todo: true })).status, 403)
  assert.equal((await pintar('dm', { capa: 'otra', valor: true, todo: true })).status, 400)
  assert.equal((await pintar('dm', { capa: 'niebla', valor: true, rect: { col: 0, fila: 0 } })).status, 400)
  // Revela un rectángulo: dentro sí, fuera no
  const r = await pintar('dm', { capa: 'niebla', valor: true, rect: { col: 2, fila: 3, ancho: 2, alto: 1 } })
  assert.equal(r.status, 200); assert.equal(r.json.capa, 'niebla'); assert.equal(typeof r.json.datos, 'string')
  assert.equal((await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json.niebla, r.json.datos)
  assert.equal((await mover('t1', 'personaje', ids.P1, 3, 3)).status, 200)
  assert.equal((await mover('t1', 'personaje', ids.P1, 4, 3)).status, 409)
  // El DM se mueve por la niebla
  assert.equal((await mover('dm', 'personaje', ids.P1, 9, 9)).status, 200)
  // Vuelve a tapar todo: queda como nació
  assert.equal((await pintar('dm', { capa: 'niebla', valor: false, todo: true })).json.datos, null)
  // Para el resto de los casos, todo revelado; y el token de vuelta fuera
  assert.equal((await pintar('dm', { capa: 'niebla', valor: true, todo: true })).status, 200)
  assert.equal((await pedir('dm', 'DELETE', `/partida/${ids.A}/mapa/token`, { tipo: 'personaje', ref: ids.P1 })).status, 204)
})

caso('las zonas prohibidas frenan al jugador, no al DM, y solo el DM las recibe', async () => {
  const mover = (quien, col, fila) => pedir(quien, 'PUT', `/partida/${ids.A}/mapa/token`, { tipo: 'personaje', ref: ids.P1, col, fila })
  const r = await pedir('dm', 'PUT', `/partida/${ids.A}/mapa/capa`, { capa: 'zonas', valor: true, rect: { col: 15, fila: 8, ancho: 3, alto: 2 } })
  assert.equal(r.status, 200)
  assert.equal((await mover('t1', 16, 9)).status, 409)
  assert.equal((await mover('t1', 14, 9)).status, 200)
  assert.equal((await mover('dm', 16, 9)).status, 200)
  assert.equal((await pedir('dm', 'GET', `/partida/${ids.A}/mapa`)).json.zonas, r.json.datos)
  assert.equal('zonas' in (await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json, false)
  // Se quita la zona y el token, para no estorbar a los demás casos
  assert.equal((await pedir('dm', 'PUT', `/partida/${ids.A}/mapa/capa`, { capa: 'zonas', valor: false, todo: true })).json.datos, null)
  assert.equal((await pedir('dm', 'DELETE', `/partida/${ids.A}/mapa/token`, { tipo: 'personaje', ref: ids.P1 })).status, 204)
})

caso('cada quien mueve lo suyo; el DM, lo de todos', async () => {
  const mover = (quien, tipo, ref, col, fila) => pedir(quien, 'PUT', `/partida/${ids.A}/mapa/token`, { tipo, ref, col, fila })
  // Su entrenador y su Pokémon
  let r = await mover('t1', 'personaje', ids.P1, 2, 3)
  assert.equal(r.status, 200)
  assert.deepEqual({ tipo: r.json.tipo, ref: r.json.ref, col: r.json.col, fila: r.json.fila }, { tipo: 'personaje', ref: ids.P1, col: 2, fila: 3 })
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 3, 3)).status, 200)
  // Lo ajeno no
  assert.equal((await mover('t2', 'personaje', ids.P1, 5, 5)).status, 403)
  assert.equal((await mover('t2', 'pokemon', ids.PK1, 5, 5)).status, 403)
  assert.equal((await mover('t1', 'campo', ids.C, 5, 5)).status, 403)
  // Un personaje de otra partida tampoco, aunque sea suyo
  assert.equal((await mover('t1', 'personaje', ids.PB, 5, 5)).status, 403)
  // El DM sí: lo suyo y lo de los jugadores
  assert.equal((await mover('dm', 'campo', ids.C, 6, 6)).status, 200)
  assert.equal((await mover('dm', 'personaje', ids.P2, 7, 7)).status, 409)   // sin colocar: lo pone su jugador
  assert.equal((await mover('t2', 'personaje', ids.P2, 7, 8)).status, 200)
  assert.equal((await mover('dm', 'personaje', ids.P2, 7, 7)).status, 200)
  // Mover de nuevo no duplica: sigue habiendo un token por criatura
  assert.equal((await mover('t1', 'personaje', ids.P1, 4, 4)).status, 200)
  const { tokens: toks } = (await pedir('t2', 'GET', `/partida/${ids.A}/mapa`)).json
  assert.equal(toks.length, 4)
  assert.deepEqual(toks.find(t => t.tipo === 'personaje' && t.ref === ids.P1).col, 4)
})

caso('ni fuera del mapa ni encima de otro', async () => {
  const mover = (col, fila) => pedir('t1', 'PUT', `/partida/${ids.A}/mapa/token`, { tipo: 'personaje', ref: ids.P1, col, fila })
  assert.equal((await mover(20, 0)).status, 400)    // el mapa tiene 20 x 10
  assert.equal((await mover(0, 10)).status, 400)
  assert.equal((await mover(-1, 0)).status, 400)
  assert.equal((await mover(1.5, 0)).status, 400)
  assert.equal((await mover(6, 6)).status, 409)     // ahí está lo del DM
  assert.equal((await mover(4, 4)).status, 200)     // su propia casilla no cuenta como ocupada
})

caso('una criatura grande ocupa sus casillas: no se sale del mapa ni pisa ni la pisan', async () => {
  // Un Pokémon del DM de talla Large (2 x 2)
  // La base de pruebas solo trae un puñado de especies chicas: una se pone
  // Large mientras dura el caso (es la base de pruebas, no la de verdad)
  const grande = await uno(`SELECT pokemon_id, pokemon_size FROM ${S()}.pokemon ORDER BY 1 DESC LIMIT 1`)
  await db.query(`UPDATE ${S()}.pokemon SET pokemon_size = 'Large' WHERE pokemon_id = $1`, [grande.pokemon_id])
  const mp = (await uno(`INSERT INTO ${S()}.master_pokemon (id_master, id_pokemon, pokemon_hp, pokemon_current_hp)
     VALUES ($1, $2, 10, 10) RETURNING id_master_pokemon`, [ids.dm, grande.pokemon_id])).id_master_pokemon
  const cg = (await uno(`INSERT INTO ${S()}.master_campo (id_partida, id_master_pokemon) VALUES ($1, $2) RETURNING id_campo`, [ids.A, mp])).id_campo
  const mover = (quien, tipo, ref, col, fila) => pedir(quien, 'PUT', `/partida/${ids.A}/mapa/token`, { tipo, ref, col, fila })
  assert.equal((await mover('dm', 'campo', cg, 19, 0)).status, 400)    // media criatura fuera
  assert.equal((await mover('dm', 'campo', cg, 3, 3)).status, 409)     // pisa al entrenador de (4,4)
  const r = await mover('dm', 'campo', cg, 10, 0)
  assert.equal(r.status, 200); assert.equal(r.json.lado, 2)
  assert.equal((await mover('t1', 'personaje', ids.P1, 11, 1)).status, 409)   // dentro de sus 2 x 2
  assert.equal((await mover('t1', 'personaje', ids.P1, 12, 1)).status, 200)   // justo al lado
  assert.equal((await mover('t1', 'personaje', ids.P1, 4, 4)).status, 200)
  await db.query(`DELETE FROM ${S()}.master_campo WHERE id_campo = $1`, [cg])
  await db.query(`UPDATE ${S()}.pokemon SET pokemon_size = $2 WHERE pokemon_id = $1`, [grande.pokemon_id, grande.pokemon_size])
})

caso('en combate: solo en su turno, hasta donde le alcanza la velocidad, y el DM deshace', async () => {
  const mover = (quien, tipo, ref, col, fila) => pedir(quien, 'PUT', `/partida/${ids.A}/mapa/token`, { tipo, ref, col, fila })
  const iniciativa = (turno, ronda = 1) => db.query(`UPDATE ${S()}.partida SET iniciativa = $2 WHERE id_partida = $1`, [ids.A, JSON.stringify({
    estado: 'activa', ronda, turno, participantes: [
      { clave: `u${ids.dm}`, user_id: ids.dm, es_master: true, nombre: 'DM' },
      { clave: `u${ids.t1}`, user_id: ids.t1, personaje_id: ids.P1, es_master: false, nombre: 'Uno' }] })])
  await db.query(`UPDATE ${S()}.personaje SET personaje_speed = 30 WHERE id_personaje = ANY($1::int[])`, [[ids.P1, ids.P2]])
  // Punto de partida conocido (el DM coloca sin límite): P1 en (0,9), y lo del DM le corta el paso en la columna 2
  await iniciativa(0)
  assert.equal((await mover('dm', 'personaje', ids.P1, 0, 9)).status, 200)
  // Turno del DM: el participante no se mueve; quien no está en la iniciativa (t2), sí
  assert.equal((await mover('t1', 'personaje', ids.P1, 1, 9)).status, 409)
  assert.equal((await mover('t2', 'personaje', ids.P2, 19, 9)).status, 200)
  // Su turno: 30 ft son 6 casillas
  await iniciativa(1)
  assert.equal((await mover('t1', 'personaje', ids.P1, 7, 9)).status, 409)      // 7 casillas: no llega
  let r = await mover('t1', 'personaje', ids.P1, 4, 9)
  assert.equal(r.status, 200); assert.equal(r.json.usado, 20); assert.equal(r.json.vel, 30); assert.equal(r.json.prev, true)
  assert.equal((await mover('t1', 'personaje', ids.P1, 7, 9)).status, 409)      // le quedan 10 ft
  r = await mover('t1', 'personaje', ids.P1, 6, 8)                               // la diagonal cuenta como un paso
  assert.equal(r.status, 200); assert.equal(r.json.usado, 30)
  assert.equal((await mover('t1', 'personaje', ids.P1, 6, 9)).status, 409)      // ya no le queda nada
  // El DM deshace: vuelve a (4,9) con 20 ft gastados; no se puede deshacer dos veces
  assert.equal((await pedir('t1', 'POST', `/partida/${ids.A}/mapa/token/deshacer`, { tipo: 'personaje', ref: ids.P1 })).status, 403)
  r = await pedir('dm', 'POST', `/partida/${ids.A}/mapa/token/deshacer`, { tipo: 'personaje', ref: ids.P1 })
  assert.equal(r.status, 200); assert.deepEqual([r.json.col, r.json.fila, r.json.usado, r.json.prev], [4, 9, 20, false])
  assert.equal((await pedir('dm', 'POST', `/partida/${ids.A}/mapa/token/deshacer`, { tipo: 'personaje', ref: ids.P1 })).status, 409)
  // Turno nuevo (otra ronda): el gasto vuelve a cero
  await iniciativa(1, 2)
  r = await mover('t1', 'personaje', ids.P1, 0, 9)
  assert.equal(r.status, 200); assert.equal(r.json.usado, 20)
  // Lo del DM corta el paso: con un muro de criaturas hay que rodear, y no alcanza
  await iniciativa(1, 3)
  await db.query(`UPDATE ${S()}.mapa_token SET token_col = 1, token_fila = 9 WHERE id_campo = $1`, [ids.C])
  assert.equal((await mover('t1', 'personaje', ids.P1, 1, 9)).status, 409)      // encima no
  assert.deepEqual((await mover('t1', 'personaje', ids.P1, 0, 8)).json.oportunidad, [])   // sigue pegado a lo del DM: nada
  r = await mover('t1', 'personaje', ids.P1, 2, 9)                               // lo rodea por la diagonal: 2 pasos
  assert.equal(r.status, 200); assert.deepEqual(r.json.oportunidad, [])
  // Se aleja de lo del DM (estaba pegado): le da un ataque de oportunidad
  r = await mover('t1', 'personaje', ids.P1, 4, 9)
  assert.deepEqual(r.json.oportunidad, [{ tipo: 'campo', ref: ids.C }])
  // Y al revés: lo del DM se aleja de un jugador que tenía pegado
  await db.query(`UPDATE ${S()}.mapa_token SET token_col = 3, token_fila = 9 WHERE id_campo = $1`, [ids.C])
  r = await mover('dm', 'campo', ids.C, 3, 6)
  assert.deepEqual(r.json.oportunidad, [{ tipo: 'personaje', ref: ids.P1 }])
  // El DM moviendo al jugador también lo dispara (en la mesa a veces mueve por él)
  await db.query(`UPDATE ${S()}.mapa_token SET token_col = 5, token_fila = 9 WHERE id_campo = $1`, [ids.C])
  assert.deepEqual((await mover('dm', 'personaje', ids.P1, 0, 0)).json.oportunidad, [{ tipo: 'campo', ref: ids.C }])
  await db.query(`UPDATE ${S()}.mapa_token SET token_col = 1, token_fila = 9 WHERE id_campo = $1`, [ids.C])
  await mover('dm', 'personaje', ids.P1, 2, 9)
  // Paralizado: la mitad (15 ft → 3 casillas en total; ya gastó 10)
  await iniciativa(1, 4)
  await db.query(`UPDATE ${S()}.personaje SET personaje_estados = 'paralizado' WHERE id_personaje = $1`, [ids.P1])
  assert.equal((await mover('t1', 'personaje', ids.P1, 6, 9)).status, 409)      // 4 casillas
  assert.equal((await mover('t1', 'personaje', ids.P1, 5, 9)).status, 200)      // 3 casillas
  await db.query(`UPDATE ${S()}.personaje SET personaje_estados = NULL WHERE id_personaje = $1`, [ids.P1])
  // Sin iniciativa vuelve la exploración: libre
  await db.query(`UPDATE ${S()}.partida SET iniciativa = NULL WHERE id_partida = $1`, [ids.A])
  assert.equal((await mover('t1', 'personaje', ids.P1, 18, 0)).status, 200)
  // Todo de vuelta a donde lo esperan los casos que siguen
  assert.equal((await mover('dm', 'campo', ids.C, 6, 6)).status, 200)
  assert.equal((await mover('dm', 'personaje', ids.P1, 4, 4)).status, 200)
})

caso('etapa 6: correr, terreno difícil, modos de moverse y estados que inmovilizan', async () => {
  const mover = (quien, tipo, ref, col, fila, modo) => pedir(quien, 'PUT', `/partida/${ids.A}/mapa/token`, { tipo, ref, col, fila, modo })
  const correr = (quien, tipo, ref) => pedir(quien, 'POST', `/partida/${ids.A}/mapa/token/correr`, { tipo, ref })
  const iniciativa = (ronda, turno = 1) => db.query(`UPDATE ${S()}.partida SET iniciativa = $2 WHERE id_partida = $1`, [ids.A, JSON.stringify({
    estado: 'activa', ronda, turno, participantes: [
      { clave: `u${ids.dm}`, user_id: ids.dm, es_master: true, nombre: 'DM' },
      { clave: `u${ids.t1}`, user_id: ids.t1, personaje_id: ids.P1, es_master: false, nombre: 'Uno' }] })])
  const antes = (await pedir('dm', 'GET', `/partida/${ids.A}/mapa`)).json.tokens
  const pk0 = antes.find(t => t.tipo === 'pokemon' && t.ref === ids.PK1)
  await db.query(`UPDATE ${S()}.personaje SET personaje_speed = 30 WHERE id_personaje = $1`, [ids.P1])
  await db.query(`UPDATE ${S()}.personaje_pokemon SET personaje_pokemon_speed1_name = 'Walking', personaje_pokemon_speed1_value = '20ft',
    personaje_pokemon_speed2_name = 'Flying', personaje_pokemon_speed2_value = '40ft' WHERE id_personaje_pokemon = $1`, [ids.PK1])
  // Fuera de combate no se corre
  await db.query(`UPDATE ${S()}.partida SET iniciativa = NULL WHERE id_partida = $1`, [ids.A])
  assert.equal((await mover('dm', 'personaje', ids.P1, 4, 2)).status, 200)
  assert.equal((await mover('dm', 'pokemon', ids.PK1, 16, 8)).status, pk0 ? 200 : 409)
  if (!pk0) assert.equal((await mover('t1', 'pokemon', ids.PK1, 16, 8)).status, 200)
  assert.equal((await correr('t1', 'personaje', ids.P1)).status, 409)

  // ── Correr: 30 ft = 6 casillas; corriendo, otras 6 ──
  await iniciativa(20, 0)
  assert.equal((await correr('t1', 'personaje', ids.P1)).status, 409)          // no es su turno
  await iniciativa(20)
  assert.equal((await correr('t2', 'personaje', ids.P1)).status, 403)          // lo ajeno no
  assert.equal((await mover('t1', 'personaje', ids.P1, 10, 2)).status, 200)
  assert.equal((await mover('t1', 'personaje', ids.P1, 11, 2)).status, 409)
  let r = await correr('t1', 'personaje', ids.P1)
  assert.equal(r.status, 200); assert.equal(r.json.corrio, true); assert.equal(r.json.usado, 30)
  assert.equal((await correr('t1', 'personaje', ids.P1)).status, 409)          // una vez por turno
  r = await mover('t1', 'personaje', ids.P1, 16, 2)
  assert.equal(r.status, 200); assert.equal(r.json.usado, 60); assert.equal(r.json.corrio, true)
  assert.equal((await mover('t1', 'personaje', ids.P1, 17, 2)).status, 409)
  // Al turno siguiente ya no vale haber corrido
  await iniciativa(21)
  assert.equal((await mover('t1', 'personaje', ids.P1, 9, 2)).status, 409)
  r = await mover('t1', 'personaje', ids.P1, 15, 2)
  assert.equal(r.json.corrio, false); assert.equal(r.json.usado, 5)
  assert.equal((await mover('dm', 'personaje', ids.P1, 16, 2)).status, 200)

  // ── Terreno difícil: lo pinta el DM, lo reciben todos y cuesta el doble ──
  assert.equal((await pedir('t1', 'PUT', `/partida/${ids.A}/mapa/capa`, { capa: 'dificil', valor: true, todo: true })).status, 403)
  r = await pedir('dm', 'PUT', `/partida/${ids.A}/mapa/capa`, { capa: 'dificil', valor: true, rect: { col: 11, fila: 0, ancho: 2, alto: 10 } })
  assert.equal(r.status, 200)
  assert.equal((await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json.dificil, r.json.datos)
  await iniciativa(22)
  // De (16,2) a (10,2): 4 casillas normales + 2 difíciles = 8 pasos, y tiene 6
  assert.equal((await mover('t1', 'personaje', ids.P1, 10, 2)).status, 409)
  r = await mover('t1', 'personaje', ids.P1, 12, 2)                             // 3 normales + 1 difícil = 5
  assert.equal(r.status, 200); assert.equal(r.json.usado, 25)

  // ── Modos: caminando 20 ft no cruza; volando 40 ft sí, y sin pagar el terreno ──
  r = (await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json.tokens.find(t => t.tipo === 'pokemon' && t.ref === ids.PK1)
  assert.deepEqual(r.vels, [{ modo: 'walking', ft: 20 }, { modo: 'flying', ft: 40 }])
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 10, 8, 'walking')).status, 409)
  r = await mover('t1', 'pokemon', ids.PK1, 10, 8, 'flying')
  assert.equal(r.status, 200); assert.equal(r.json.usado, 30)
  // Cambiar de modo descuenta lo ya recorrido: caminando (20) ya no le queda nada; sin decir modo usa el más rápido
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 9, 8, 'walking')).status, 409)
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 8, 8)).status, 200)

  // ── Estados: Dormido y Paralizado sin poder actuar no se mueven; el DM los mueve igual ──
  await iniciativa(23)
  await db.query(`UPDATE ${S()}.personaje SET personaje_estados = 'dormido' WHERE id_personaje = $1`, [ids.P1])
  assert.equal((await mover('t1', 'personaje', ids.P1, 13, 2)).status, 409)
  await db.query(`UPDATE ${S()}.personaje SET personaje_estados = 'paralizado', personaje_estados_meta = '{"paralizado":{"incapacitado":true}}' WHERE id_personaje = $1`, [ids.P1])
  assert.equal((await mover('t1', 'personaje', ids.P1, 13, 2)).status, 409)
  await db.query(`UPDATE ${S()}.personaje SET personaje_estados_meta = NULL WHERE id_personaje = $1`, [ids.P1])
  assert.equal((await mover('t1', 'personaje', ids.P1, 13, 2)).status, 200)    // paralizado a secas: a la mitad, pero se mueve
  assert.equal((await mover('dm', 'personaje', ids.P1, 4, 4)).status, 200)

  // Todo como estaba para los casos que siguen
  await db.query(`UPDATE ${S()}.personaje SET personaje_estados = NULL WHERE id_personaje = $1`, [ids.P1])
  await db.query(`UPDATE ${S()}.partida SET iniciativa = NULL WHERE id_partida = $1`, [ids.A])
  assert.equal((await pedir('dm', 'PUT', `/partida/${ids.A}/mapa/capa`, { capa: 'dificil', valor: false, todo: true })).json.datos, null)
  if (pk0) assert.equal((await mover('dm', 'pokemon', ids.PK1, pk0.col, pk0.fila)).status, 200)
  else assert.equal((await pedir('t1', 'DELETE', `/partida/${ids.A}/mapa/token`, { tipo: 'pokemon', ref: ids.PK1 })).status, 204)
})

caso('etapa 8: diagonales 5-10-5, reacción del DM, retirarse, muros y derribado', async () => {
  const mover = (quien, tipo, ref, col, fila, modo) => pedir(quien, 'PUT', `/partida/${ids.A}/mapa/token`, { tipo, ref, col, fila, modo })
  const hacer = (quien, que, body) => pedir(quien, 'POST', `/partida/${ids.A}/mapa/token/${que}`, body)
  const pintar = (body) => pedir('dm', 'PUT', `/partida/${ids.A}/mapa/capa`, body)
  const iniciativa = (ronda, turno = 1) => db.query(`UPDATE ${S()}.partida SET iniciativa = $2 WHERE id_partida = $1`, [ids.A, JSON.stringify({
    estado: 'activa', ronda, turno, participantes: [
      { clave: `u${ids.dm}`, user_id: ids.dm, es_master: true, nombre: 'DM' },
      { clave: `u${ids.t1}`, user_id: ids.t1, personaje_id: ids.P1, es_master: false, nombre: 'Uno' }] })])
  const yo = { tipo: 'personaje', ref: ids.P1 }
  const antes = (await pedir('dm', 'GET', `/partida/${ids.A}/mapa`)).json.tokens
  const p0 = antes.find(t => t.tipo === 'personaje' && t.ref === ids.P1), c0 = antes.find(t => t.tipo === 'campo' && t.ref === ids.C)
  assert.equal((await mover('dm', 'personaje', ids.P1, 2, 2)).status, 200)
  assert.equal((await mover('dm', 'campo', ids.C, 3, 1)).status, 200)

  // ── Diagonales 5-10-5: 30 ft son cuatro diagonales (5+10+5+10), no seis ──
  await iniciativa(30)
  assert.equal((await mover('t1', 'personaje', ids.P1, 7, 7)).status, 409)
  let r = await mover('t1', 'personaje', ids.P1, 6, 6)
  assert.equal(r.status, 200); assert.equal(r.json.usado, 30)
  assert.deepEqual(r.json.oportunidad, [{ tipo: 'campo', ref: ids.C }])
  // De a una casilla tampoco sale más barato: la cuenta de diagonales sigue durante el turno
  await iniciativa(31)
  assert.equal((await mover('t1', 'personaje', ids.P1, 7, 7)).json.usado, 5)
  assert.equal((await mover('t1', 'personaje', ids.P1, 8, 8)).json.usado, 15)
  assert.equal((await mover('t1', 'personaje', ids.P1, 9, 9)).json.usado, 20)

  // ── Lo del DM: un ataque de oportunidad por ronda ──
  await mover('dm', 'campo', ids.C, 10, 8)
  await iniciativa(32)
  assert.deepEqual((await mover('t1', 'personaje', ids.P1, 8, 9)).json.oportunidad, [{ tipo: 'campo', ref: ids.C }])
  assert.equal((await hacer('t1', 'reaccion', { ref: ids.C })).status, 403)
  r = await hacer('dm', 'reaccion', { ref: ids.C })
  assert.equal(r.status, 200); assert.equal(r.json.reac, 32)
  await mover('dm', 'campo', ids.C, 9, 8)
  assert.deepEqual((await mover('t1', 'personaje', ids.P1, 7, 9)).json.oportunidad, [])   // ya gastó la reacción
  await mover('dm', 'campo', ids.C, 8, 8)
  await iniciativa(33)                                                                   // ronda nueva: la recupera
  assert.deepEqual((await mover('t1', 'personaje', ids.P1, 5, 9)).json.oportunidad, [{ tipo: 'campo', ref: ids.C }])

  // ── Retirarse: ese turno no provoca ──
  await mover('dm', 'campo', ids.C, 6, 8)
  await iniciativa(34, 0)
  assert.equal((await hacer('t1', 'retirarse', yo)).status, 409)                         // no es su turno
  await iniciativa(34)
  assert.equal((await hacer('t2', 'retirarse', yo)).status, 403)
  r = await hacer('t1', 'retirarse', yo)
  assert.equal(r.status, 200); assert.equal(r.json.retiro, true)
  assert.equal((await hacer('t1', 'retirarse', yo)).status, 409)
  r = await mover('t1', 'personaje', ids.P1, 3, 9)
  assert.equal(r.status, 200); assert.deepEqual(r.json.oportunidad, [])
  await iniciativa(35)
  assert.equal((await mover('t1', 'personaje', ids.P1, 4, 9)).json.retiro, false)        // solo valía ese turno

  // ── En medio de la iniciativa el jugador no se quita del mapa (el DM sí puede) ──
  assert.equal((await pedir('t1', 'DELETE', `/partida/${ids.A}/mapa/token`, yo)).status, 409)
  assert.equal((await pedir('t2', 'DELETE', `/partida/${ids.A}/mapa/token`, { tipo: 'personaje', ref: ids.P2 })).status, 409)

  // ── Muros: no se pisan ni se cruzan; al DM no lo frenan ──
  assert.equal((await pedir('t1', 'PUT', `/partida/${ids.A}/mapa/capa`, { capa: 'muro', valor: true, todo: true })).status, 403)
  r = await pintar({ capa: 'muro', valor: true, rect: { col: 2, fila: 0, ancho: 1, alto: 10 } })
  assert.equal(r.status, 200)
  assert.equal((await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json.muro, r.json.datos)
  await iniciativa(36)
  assert.equal((await mover('t1', 'personaje', ids.P1, 2, 9)).status, 409)
  assert.equal((await mover('t1', 'personaje', ids.P1, 1, 9)).status, 409)
  assert.equal((await mover('dm', 'personaje', ids.P1, 1, 9)).status, 200)
  assert.equal((await mover('dm', 'personaje', ids.P1, 4, 9)).status, 200)
  assert.equal((await pintar({ capa: 'muro', valor: false, todo: true })).json.datos, null)

  // ── Etapa 9, terrenos. Agua: a quien no nada le cuesta el doble ──
  r = await pintar({ capa: 'agua', valor: true, rect: { col: 5, fila: 0, ancho: 1, alto: 10 } })
  assert.equal(r.status, 200)
  assert.equal((await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json.agua, r.json.datos)
  await iniciativa(40)
  r = await mover('t1', 'personaje', ids.P1, 5, 9)
  assert.equal(r.status, 200); assert.equal(r.json.usado, 10); assert.equal(r.json.peligro, undefined)
  await pintar({ capa: 'agua', valor: false, todo: true })
  // Abismo: ni se pisa ni se cruza a pie; al DM no lo frena
  await pintar({ capa: 'abismo', valor: true, rect: { col: 6, fila: 0, ancho: 1, alto: 10 } })
  await iniciativa(41)
  assert.equal((await mover('t1', 'personaje', ids.P1, 6, 9)).status, 409)
  assert.equal((await mover('t1', 'personaje', ids.P1, 7, 9)).status, 409)
  await pintar({ capa: 'abismo', valor: false, todo: true })
  // Peligro: se avisa al entrar, no al moverse dentro
  await pintar({ capa: 'peligro', valor: true, rect: { col: 6, fila: 8, ancho: 2, alto: 2 } })
  assert.equal((await mover('t1', 'personaje', ids.P1, 6, 9)).json.peligro, true)
  assert.equal((await mover('t1', 'personaje', ids.P1, 7, 9)).json.peligro, undefined)
  await pintar({ capa: 'peligro', valor: false, todo: true })
  assert.equal((await pintar({ capa: 'cobertura', valor: true, rect: { col: 0, fila: 0, ancho: 1, alto: 1 } })).status, 200)
  await pintar({ capa: 'cobertura', valor: false, todo: true })
  assert.equal((await mover('dm', 'personaje', ids.P1, 4, 9)).status, 200)

  // ── Derribado: no se mueve hasta levantarse, que cuesta la mitad de la velocidad ──
  await iniciativa(37)
  await db.query(`UPDATE ${S()}.personaje SET personaje_estados = 'derribado' WHERE id_personaje = $1`, [ids.P1])
  assert.equal((await mover('t1', 'personaje', ids.P1, 5, 9)).status, 409)
  r = await hacer('t1', 'levantarse', yo)
  assert.equal(r.status, 200); assert.equal(r.json.usado, 15)
  await db.query(`UPDATE ${S()}.personaje SET personaje_estados = NULL WHERE id_personaje = $1`, [ids.P1])
  assert.equal((await mover('t1', 'personaje', ids.P1, 7, 9)).json.usado, 30)
  assert.equal((await mover('t1', 'personaje', ids.P1, 8, 9)).status, 409)
  await iniciativa(38)
  await mover('t1', 'personaje', ids.P1, 12, 9)
  assert.equal((await hacer('t1', 'levantarse', yo)).status, 409)                        // ya no le queda la mitad

  // Todo como estaba para los casos que siguen
  await db.query(`UPDATE ${S()}.partida SET iniciativa = NULL WHERE id_partida = $1`, [ids.A])
  assert.equal((await mover('dm', 'campo', ids.C, c0.col, c0.fila)).status, 200)
  assert.equal((await mover('dm', 'personaje', ids.P1, p0.col, p0.fila)).status, 200)
})

caso('etapa 8: invocar cerca del entrenador, regresar a la pokébola y figuras del DM', async () => {
  const ruta = `/partida/${ids.A}/mapa`
  const mover = (quien, tipo, ref, col, fila) => pedir(quien, 'PUT', `${ruta}/token`, { tipo, ref, col, fila })
  const quitar = (quien, tipo, ref) => pedir(quien, 'DELETE', `${ruta}/token`, { tipo, ref })
  const pintar = (body) => pedir('dm', 'PUT', `${ruta}/capa`, body)
  const enJuego = (v) => db.query(`UPDATE ${S()}.personaje_pokemon SET personaje_pokemon_is_in_game = $2 WHERE id_personaje_pokemon = $1`, [ids.PK1, v])
  const pokes = async (quien) => (await pedir(quien, 'GET', ruta)).json.tokens.filter(t => t.tipo === 'pokemon')
  const antes = (await pedir('dm', 'GET', ruta)).json.tokens
  const p0 = antes.find(t => t.tipo === 'personaje' && t.ref === ids.P1), pk0 = antes.find(t => t.tipo === 'pokemon')
  assert.equal((await mover('dm', 'personaje', ids.P1, 2, 2)).status, 200)
  if (pk0) assert.equal((await quitar('t1', 'pokemon', ids.PK1)).status, 204)

  // ── Invocar: a 30 ft o menos del entrenador ──
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 9, 2)).status, 409)      // 35 ft
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 8, 2)).status, 200)      // 30 ft
  // Ya en el mapa se mueve como siempre (fuera de combate, libre)
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 15, 2)).status, 200)

  // ── Regresarlo: solo a 30 ft o menos y a la vista; su ficha se va del mapa en el acto ──
  const regresar = (quien, v) => pedir(quien, 'PATCH', `/personaje/${ids.P1}/pokemon/${ids.PK1}/en-juego`, { en_juego: v })
  const fichasPk = async () => Number((await uno(`SELECT count(*) AS n FROM ${S()}.mapa_token WHERE id_personaje_pokemon = $1`, [ids.PK1])).n)
  assert.equal((await regresar('t1', false)).status, 409)                      // está a 65 ft
  assert.equal(await fichasPk(), 1)
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 8, 2)).status, 200)
  let rg = await regresar('t1', false)
  assert.equal(rg.status, 200); assert.equal(rg.json.mapa_quitados.length, 1); assert.equal(rg.json.mapa_quitados[0].ref, ids.PK1)
  assert.equal(await fichasPk(), 0)
  rg = await regresar('t1', true)
  assert.equal(rg.status, 200); assert.deepEqual(rg.json.mapa_quitados, [])
  assert.deepEqual(await pokes('t1'), [])                                      // invocado de nuevo: hay que colocarlo
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 15, 2)).status, 409)     // …y cerca
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 8, 2)).status, 200)
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 15, 2)).status, 200)

  // ── Regresarlo a la pokébola lo saca del mapa; al invocarlo de nuevo hay que colocarlo ──
  await enJuego(false)
  assert.deepEqual(await pokes('t2'), [])
  assert.deepEqual(await pokes('dm'), [])
  await enJuego(true)
  assert.deepEqual(await pokes('t1'), [])

  // ── …y a la vista del entrenador: un muro en medio no deja ──
  await pintar({ capa: 'muro', valor: true, rect: { col: 4, fila: 0, ancho: 1, alto: 10 } })
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 6, 2)).status, 409)
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 3, 3)).status, 200)
  await pintar({ capa: 'muro', valor: false, todo: true })

  // ── Sin el entrenador en el mapa no hay desde dónde ──
  assert.equal((await quitar('t1', 'pokemon', ids.PK1)).status, 204)
  assert.equal((await quitar('t1', 'personaje', ids.P1)).status, 204)
  assert.equal((await mover('t1', 'pokemon', ids.PK1, 3, 3)).status, 409)
  assert.equal((await mover('t1', 'personaje', ids.P1, 2, 2)).status, 200)

  // ── Figuras: las pinta el DM, las ven todos (las que tocan algo revelado) ──
  const fig = { forma: 'estrella', col: 1, fila: 1, ancho: 2, alto: 2, color: '#FF453A', relleno: true }
  assert.equal((await pedir('t1', 'PUT', `${ruta}/figuras`, { figuras: [fig] })).status, 403)
  let r = await pedir('dm', 'PUT', `${ruta}/figuras`, { figuras: [fig, { ...fig, forma: 'rombo' }, { ...fig, col: 19, ancho: 3 }, { ...fig, color: 'rojo' }] })
  assert.equal(r.status, 200); assert.equal(r.json.figuras.length, 1)
  assert.equal(r.json.figuras[0].forma, 'estrella'); assert.equal(r.json.figuras[0].relleno, true)
  assert.equal((await pedir('t1', 'GET', ruta)).json.figuras.length, 1)
  await pintar({ capa: 'niebla', valor: false, todo: true })
  assert.equal((await pedir('t1', 'GET', ruta)).json.figuras.length, 0)
  assert.equal((await pedir('dm', 'GET', ruta)).json.figuras.length, 1)
  await pintar({ capa: 'niebla', valor: true, todo: true })
  assert.deepEqual((await pedir('dm', 'PUT', `${ruta}/figuras`, { figuras: [] })).json.figuras, [])

  // Todo como estaba para los casos que siguen
  assert.equal((await mover('dm', 'personaje', ids.P1, p0.col, p0.fila)).status, 200)
  if (pk0) {
    assert.equal((await mover('t1', 'pokemon', ids.PK1, p0.col + 1, p0.fila)).status, 200)
    assert.equal((await mover('dm', 'pokemon', ids.PK1, pk0.col, pk0.fila)).status, 200)
  }
})

caso('etapa 7, niebla inviolable: al jugador no le llega lo del DM que está tapado', async () => {
  const pintar = (body) => pedir('dm', 'PUT', `/partida/${ids.A}/mapa/capa`, body)
  const ver = async (quien) => (await pedir(quien, 'GET', `/partida/${ids.A}/mapa`)).json
  const delDm = (d) => d.tokens.filter(t => t.tipo === 'campo').map(t => t.ref)
  // Todo tapado: lo del DM (en 6,6) solo lo recibe el DM; los jugadores se siguen viendo entre ellos
  await pintar({ capa: 'niebla', valor: false, todo: true })
  await pintar({ capa: 'dificil', valor: true, rect: { col: 5, fila: 5, ancho: 3, alto: 3 } })
  let j = await ver('t1'), d = await ver('dm')
  assert.deepEqual(delDm(d), [ids.C])
  assert.deepEqual(delDm(j), [])
  assert.ok(j.tokens.some(t => t.tipo === 'personaje' && t.ref === ids.P2))
  assert.equal(j.dificil, null)                 // el terreno difícil tapado tampoco
  assert.equal(typeof d.dificil, 'string')
  // Revelar al lado no lo delata; revelar su casilla, sí. Del terreno, solo la parte revelada
  await pintar({ capa: 'niebla', valor: true, rect: { col: 0, fila: 0, ancho: 6, alto: 6 } })
  j = await ver('t1')
  assert.deepEqual(delDm(j), [])
  assert.equal(typeof j.dificil, 'string'); assert.notEqual(j.dificil, d.dificil)
  await pintar({ capa: 'niebla', valor: true, rect: { col: 6, fila: 6, ancho: 1, alto: 1 } })
  assert.deepEqual(delDm(await ver('t1')), [ids.C])
  // Vuelve a taparse: desaparece
  await pintar({ capa: 'niebla', valor: false, rect: { col: 6, fila: 6, ancho: 1, alto: 1 } })
  assert.deepEqual(delDm(await ver('t2')), [])
  // Como estaba: todo revelado y sin terreno difícil
  await pintar({ capa: 'niebla', valor: true, todo: true })
  j = await ver('t1')
  assert.deepEqual(delDm(j), [ids.C]); assert.equal(j.dificil, d.dificil)
  assert.equal((await pintar({ capa: 'dificil', valor: false, todo: true })).json.datos, null)
})

caso('al quitar el mapa y volver a ponerlo, cada quien sigue donde estaba', async () => {
  assert.equal((await pedir('dm', 'PATCH', `/partida/${ids.A}/mapa/activo`, { id_mapa: ids.M1 })).json.tokens.length, 0)
  assert.equal((await pedir('dm', 'PATCH', `/partida/${ids.A}/mapa/activo`, { id_mapa: null })).json.mapa, null)
  const r = await pedir('dm', 'PATCH', `/partida/${ids.A}/mapa/activo`, { id_mapa: ids.M2 })
  assert.equal(r.json.tokens.length, 4)
  // Cada mapa que se pone vuelve a entrar oculto
  assert.equal(r.json.visible, false)
  assert.equal((await pedir('dm', 'PUT', `/partida/${ids.A}/mapa/visible`, { visible: true })).status, 200)
})

caso('sacar un token: lo suyo, o el DM', async () => {
  const quitar = (quien, tipo, ref) => pedir(quien, 'DELETE', `/partida/${ids.A}/mapa/token`, { tipo, ref })
  assert.equal((await quitar('t2', 'pokemon', ids.PK1)).status, 403)
  assert.equal((await quitar('t1', 'pokemon', ids.PK1)).status, 204)
  assert.equal((await quitar('dm', 'personaje', ids.P2)).status, 204)
  assert.equal((await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json.tokens.length, 2)
})

caso('recalibrar saca los tokens que quedan fuera; quitar del campo borra su token', async () => {
  // Casillas de 100: el mapa pasa a 10 x 5 y el (6,6) del DM deja de existir
  const r = await pedir('dm', 'PATCH', `/partida/${ids.A}/mapas/${ids.M2}`, { celda: 100 })
  assert.equal(r.status, 200)
  let toks = (await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json.tokens
  assert.deepEqual(toks.map(t => t.tipo), ['personaje'])
  await pedir('dm', 'PUT', `/partida/${ids.A}/mapa/token`, { tipo: 'campo', ref: ids.C, col: 0, fila: 0 })
  await db.query(`DELETE FROM ${S()}.master_campo WHERE id_campo = $1`, [ids.C])
  toks = (await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json.tokens
  assert.deepEqual(toks.map(t => t.tipo), ['personaje'])
})

caso('borrar el mapa puesto deja la mesa sin mapa', async () => {
  assert.equal((await pedir('t1', 'DELETE', `/partida/${ids.A}/mapas/${ids.M2}`)).status, 403)
  assert.equal((await pedir('dm', 'DELETE', `/partida/${ids.A}/mapas/${ids.M2}`)).status, 204)
  assert.deepEqual((await pedir('t1', 'GET', `/partida/${ids.A}/mapa`)).json, { mapa: null, tokens: [] })
})
