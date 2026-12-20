// Pruebas de permisos de la API contra la base de datos de pruebas
// (`pokemondnd_test`, se crea con `npm run test:db`). Si esa base no existe,
// las pruebas se saltan: `npm test` sigue sirviendo sin ella.
//
// Cada prueba comprueba QUIÉN puede hacer algo, no qué hace: el dueño, otro
// jugador de la mesa, un jugador de otra partida, el DM y otro máster.
process.env.DB_NAME = 'pokemondnd_test'
process.env.DB_POOL_MAX = '4'

const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')

let app, db, server, base, disponible = true
const ids = {}
const tokens = {}
const SUF = `p${Date.now()}`

const S = () => `"${db.SCHEMA}"`
const uno = async (sql, params) => (await db.query(sql, params)).rows[0]

const pedir = async (quien, metodo, ruta, body) => {
  const res = await fetch(base + ruta, {
    method: metodo,
    headers: {
      ...(quien ? { Authorization: `Bearer ${tokens[quien]}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  return res
}
const estado = async (...a) => (await pedir(...a)).status

before(async () => {
  try {
    db = require('../../src/config/db')
    await db.query('SELECT 1')
  } catch { disponible = false; return }
  app = require('../../src/app')
  const { JWT_SECRET } = require('../../src/config/jwt')

  // Cada corrida crea sus propios usuarios y partidas (con un sufijo único):
  // así no choca con los otros archivos de pruebas, que corren a la vez.
  // Lo único compartido son los intentos de login de esta máquina.
  await db.query(`DELETE FROM ${S()}.limite_intento WHERE clave LIKE 'login-%'`)

  const rol = async (n) => (await uno(`SELECT role_id FROM ${S()}.roles WHERE role_name = $1`, [n])).role_id
  const usuario = async (clave, rolNombre) => {
    const u = await uno(
      `INSERT INTO ${S()}.usuarios (user_name, user_password, role_id) VALUES ($1, 'x', $2) RETURNING user_id`,
      [`${SUF}_${clave}`, await rol(rolNombre)])
    ids[clave] = u.user_id
    tokens[clave] = jwt.sign({ user_id: u.user_id, user_name: `${SUF}_${clave}`, role: rolNombre }, JWT_SECRET, { expiresIn: '1h' })
  }
  await usuario('dm1', 'master'); await usuario('dm2', 'master')
  await usuario('t1', 'trainer'); await usuario('t2', 'trainer'); await usuario('t3', 'trainer')
  // t1 con un token que DICE máster (firma válida, rol viejo): no debe valer
  tokens.t1falso = jwt.sign({ user_id: ids.t1, user_name: `${SUF}_t1`, role: 'master' }, JWT_SECRET, { expiresIn: '1h' })

  const partida = async (clave, owner) => {
    ids[clave] = (await uno(
      `INSERT INTO ${S()}.partida (nombre_partida, owner_partida) VALUES ($1, $2) RETURNING id_partida`,
      [clave, ids[owner]])).id_partida
  }
  await partida('A', 'dm1'); await partida('B', 'dm2')

  const personaje = async (clave, user, part) => {
    const up = await uno(
      `INSERT INTO ${S()}.usuarios_partida (user_id, id_partida) VALUES ($1, $2) RETURNING id_usuarios_partida`,
      [ids[user], ids[part]])
    ids[clave] = (await uno(
      `INSERT INTO ${S()}.personaje (id_usuario_partida, nombre_personaje) VALUES ($1, $2) RETURNING id_personaje`,
      [up.id_usuarios_partida, clave])).id_personaje
  }
  await personaje('P1', 't1', 'A'); await personaje('P2', 't2', 'A'); await personaje('P3', 't3', 'B')

  const idPokemon = (await uno(`SELECT pokemon_id FROM ${S()}.pokemon ORDER BY 1 LIMIT 1`)).pokemon_id
  const pokemon = async (clave, pers) => {
    ids[clave] = (await uno(
      `INSERT INTO ${S()}.personaje_pokemon (id_personaje, id_pokemon, pokemon_hp, pokemon_current_hp)
       VALUES ($1, $2, 20, 20) RETURNING id_personaje_pokemon`, [ids[pers], idPokemon])).id_personaje_pokemon
  }
  await pokemon('PP1', 'P1'); await pokemon('PP3', 'P3')

  ids.N1 = (await uno(
    `INSERT INTO ${S()}.notas (id_personaje, nota) VALUES ($1, 'secreta') RETURNING id_nota`, [ids.P1])).id_nota
  ids.MP1 = (await uno(
    `INSERT INTO ${S()}.master_pokemon (id_master, id_pokemon, pokemon_hp, pokemon_current_hp)
     VALUES ($1, $2, 30, 30) RETURNING id_master_pokemon`, [ids.dm1, idPokemon])).id_master_pokemon
  await db.query(`INSERT INTO ${S()}.master_campo (id_partida, id_master_pokemon) VALUES ($1, $2)`, [ids.A, ids.MP1])

  await new Promise(r => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}/api`
})

after(async () => {
  if (server) await new Promise(r => server.close(r))
  // El pool se cierra solo al terminar el proceso (node --test lo espera poco)
  setTimeout(() => process.exit(0), 200).unref()
})

const caso = (nombre, fn) => test(nombre, async (t) => {
  if (!disponible) return t.skip('sin base de datos de pruebas (npm run test:db)')
  await fn()
})

caso('sin sesión no se entra a nada privado', async () => {
  assert.equal(await estado(null, 'GET', `/personaje/${ids.P1}/full`), 401)
  assert.equal(await estado(null, 'POST', '/feats-bonus', { id_feat: 1 }), 401)
})

caso('la ficha la lee la mesa, no alguien de otra partida', async () => {
  assert.equal(await estado('t1', 'GET', `/personaje/${ids.P1}/full`), 200)
  assert.equal(await estado('t2', 'GET', `/personaje/${ids.P1}/full`), 200)
  assert.equal(await estado('dm1', 'GET', `/personaje/${ids.P1}/full`), 200)
  assert.equal(await estado('t3', 'GET', `/personaje/${ids.P1}/full`), 403)
  assert.equal(await estado('dm2', 'GET', `/personaje/${ids.P1}/full`), 403)
  assert.equal(await estado('t1', 'GET', '/personaje/999999/full'), 404)
})

caso('la vida la cambia el dueño o el DM de la partida', async () => {
  const cuerpo = { current_hp: 5 }
  assert.equal(await estado('t2', 'PATCH', `/personaje/${ids.P1}/combate`, cuerpo), 403)
  assert.equal(await estado('t3', 'PATCH', `/personaje/${ids.P1}/combate`, cuerpo), 403)
  assert.equal(await estado('dm2', 'PATCH', `/personaje/${ids.P1}/combate`, cuerpo), 403)
  assert.equal(await estado('t1', 'PATCH', `/personaje/${ids.P1}/combate`, cuerpo), 200)
  assert.equal(await estado('dm1', 'PATCH', `/personaje/${ids.P1}/combate`, cuerpo), 200)
})

caso('pokédollars y experiencia ajenos, no', async () => {
  assert.equal(await estado('t2', 'PATCH', `/personaje/${ids.P1}/pokedollars/add`, { cantidad: 100 }), 403)
  assert.equal(await estado('t3', 'PATCH', `/personaje/${ids.P1}/pokemon/${ids.PP1}/experiencia`, { cantidad: 100 }), 403)
  assert.equal(await estado('t2', 'DELETE', `/personaje/${ids.P1}/pokemon/${ids.PP1}`), 403)
})

caso('el Pokémon de la ruta tiene que ser de ese personaje', async () => {
  // t1 es dueño de P1, pero PP3 es de otro personaje
  assert.equal(await estado('t1', 'PATCH', `/personaje/${ids.P1}/pokemon/${ids.PP3}/combate`, { current_hp: 1 }), 404)
  assert.equal(await estado('t1', 'GET', `/personaje/${ids.P1}/pokemon/${ids.PP3}`), 404)
  assert.equal(await estado('t1', 'PATCH', `/personaje/${ids.P1}/pokemon/${ids.PP1}/combate`, { current_hp: 7 }), 200)
})

caso('habilitar la edición, el centro Pokémon y la inspiración son del DM', async () => {
  for (const [ruta, cuerpo] of [['editable', { is_editable: true }], ['centro-pokemon', { en_centro: true }], ['inspirado', { inspirado: true }]]) {
    assert.equal(await estado('t1', 'PATCH', `/personaje/${ids.P1}/${ruta}`, cuerpo), 403, ruta)
    assert.equal(await estado('dm2', 'PATCH', `/personaje/${ids.P1}/${ruta}`, cuerpo), 403, ruta)
    assert.equal(await estado('dm1', 'PATCH', `/personaje/${ids.P1}/${ruta}`, cuerpo), 200, ruta)
  }
})

caso('las notas son del dueño (y su DM)', async () => {
  assert.equal(await estado('t1', 'GET', `/notas?id_personaje=${ids.P1}`), 200)
  assert.equal(await estado('dm1', 'GET', `/notas?id_personaje=${ids.P1}`), 200)
  assert.equal(await estado('t2', 'GET', `/notas?id_personaje=${ids.P1}`), 403)
  assert.equal(await estado('t2', 'GET', `/notas/${ids.N1}`), 403)
  assert.equal(await estado('t2', 'PATCH', `/notas/${ids.N1}`, { nota: 'pisada' }), 403)
  assert.equal(await estado('t3', 'DELETE', `/notas/${ids.N1}`), 403)
  assert.equal(await estado('t2', 'POST', '/notas', { id_personaje: ids.P1, nota: 'ajena' }), 403)
  assert.equal(await estado('t1', 'PATCH', `/notas/${ids.N1}`, { nota: 'mía' }), 200)
})

caso('lo de una partida solo lo ve y lo escribe quien está en ella', async () => {
  for (const ruta of ['log', 'campo', 'iniciativa', 'clima', 'mapa-pin']) {
    assert.equal(await estado('t1', 'GET', `/partida/${ids.A}/${ruta}`), 200, ruta)
    assert.equal(await estado('t3', 'GET', `/partida/${ids.A}/${ruta}`), 403, ruta)
  }
  assert.equal(await estado('t3', 'POST', `/partida/${ids.A}/log`, { texto: 'intruso' }), 403)
  assert.equal(await estado('t3', 'GET', `/personaje/party?id_partida=${ids.A}`), 403)
  assert.equal(await estado('t1', 'GET', `/personaje/party?id_partida=${ids.A}`), 200)
})

caso('un máster no toca la partida de otro máster', async () => {
  assert.equal(await estado('dm1', 'GET', `/partida/${ids.A}`), 200)
  assert.equal(await estado('dm2', 'GET', `/partida/${ids.A}`), 403)
  assert.equal(await estado('dm2', 'PATCH', `/partida/${ids.A}/clima`, { clima: 'sol' }), 403)
  assert.equal(await estado('dm2', 'GET', `/partida/${ids.A}/usuarios`), 403)
  assert.equal(await estado('dm2', 'POST', `/partida/${ids.A}/usuarios`, { user_id: ids.t3 }), 403)
  assert.equal(await estado('t1', 'PATCH', `/partida/${ids.A}/clima`, { clima: 'sol' }), 403)
})

caso('los Pokémon del máster: los lee la mesa, los toca su dueño', async () => {
  assert.equal(await estado('dm1', 'GET', `/master/pokemon/${ids.MP1}`), 200)
  assert.equal(await estado('t1', 'GET', `/master/pokemon/${ids.MP1}`), 200)    // está en su mesa
  assert.equal(await estado('t3', 'GET', `/master/pokemon/${ids.MP1}`), 404)    // no es su mesa
  assert.equal(await estado('dm2', 'GET', `/master/pokemon/${ids.MP1}`), 404)
  assert.equal(await estado('t1', 'PATCH', `/master/pokemon/${ids.MP1}/combate`, { current_hp: 1 }), 403)
  assert.equal(await estado('dm2', 'PATCH', `/master/pokemon/${ids.MP1}/combate`, { current_hp: 1 }), 404)
  assert.equal(await estado('dm1', 'PATCH', `/master/pokemon/${ids.MP1}/combate`, { current_hp: 9 }), 200)
  assert.equal(await estado('t1', 'GET', '/master/pokemon'), 403)
  assert.equal(await estado('t1', 'GET', '/master/npc'), 403)
})

caso('el rol se lee de la base de datos, no del token', async () => {
  assert.equal(await estado('t1falso', 'GET', '/usuarios'), 403)
  assert.equal(await estado('dm1', 'GET', '/usuarios'), 200)
})

caso('un máster no administra a otros másters ni concede el rol', async () => {
  assert.equal(await estado('dm1', 'PUT', `/usuarios/${ids.dm2}`, { user_password: 'robada123' }), 403)
  assert.equal(await estado('dm1', 'DELETE', `/usuarios/${ids.dm2}`), 403)
  assert.equal(await estado('dm1', 'POST', '/usuarios', { user_name: `${SUF}_nuevo_dm`, user_password: 'clave12345', role_id: 1 }), 403)
  assert.equal(await estado('dm1', 'PUT', `/usuarios/${ids.t3}`, { role_id: 1 }), 403)
})

caso('no quedan rutas de depuración ni detalles internos en los errores', async () => {
  assert.equal(await estado(null, 'GET', '/debug'), 404)
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{mal' })
  assert.equal(res.status, 400)
  assert.equal((await res.json()).detail, undefined)
})

caso('el login se frena tras varios intentos fallidos', async () => {
  const intento = () => estado(null, 'POST', '/auth/login', { user_name: `${SUF}_t2`, user_password: 'no-es' })
  for (let i = 0; i < 8; i++) assert.equal(await intento(), 401)
  assert.equal(await intento(), 429)
})

caso('inspiración: la da el DM, la gasta su dueño y solo una vez', async () => {
  const ruta = `/personaje/${ids.P1}/inspirado`
  assert.equal(await estado('dm1', 'PATCH', ruta, { inspirado: false }), 200)
  assert.equal(await estado('t1', 'POST', `${ruta}/usar`), 409)
  assert.equal(await estado('dm1', 'PATCH', ruta, { inspirado: true }), 200)
  assert.equal(await estado('t2', 'POST', `${ruta}/usar`), 403)
  assert.deepEqual((await Promise.all([estado('t1', 'POST', `${ruta}/usar`), estado('t1', 'POST', `${ruta}/usar`)])).sort(), [200, 409])
})
