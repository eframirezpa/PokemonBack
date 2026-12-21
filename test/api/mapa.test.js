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
    `INSERT INTO ${S()}.personaje_pokemon (id_personaje, id_pokemon, pokemon_hp, pokemon_current_hp)
     VALUES ($1, $2, 10, 10) RETURNING id_personaje_pokemon`, [ids.P1, ids.especie])).id_personaje_pokemon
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

caso('al quitar el mapa y volver a ponerlo, cada quien sigue donde estaba', async () => {
  assert.equal((await pedir('dm', 'PATCH', `/partida/${ids.A}/mapa/activo`, { id_mapa: ids.M1 })).json.tokens.length, 0)
  assert.equal((await pedir('dm', 'PATCH', `/partida/${ids.A}/mapa/activo`, { id_mapa: null })).json.mapa, null)
  const r = await pedir('dm', 'PATCH', `/partida/${ids.A}/mapa/activo`, { id_mapa: ids.M2 })
  assert.equal(r.json.tokens.length, 4)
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
