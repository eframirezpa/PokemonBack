// Mecánicas de mesa contra la base de pruebas (npm run test:db): vida por
// diferencia, clima con causante, casillas de acción y efectos con duración.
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

before(async () => {
  try { db = require('../../src/config/db'); await db.query('SELECT 1') } catch { disponible = false; return }
  const app = require('../../src/app')
  const { JWT_SECRET } = require('../../src/config/jwt')
  const sufijo = `m${Date.now()}`
  const rol = async (n) => (await uno(`SELECT role_id FROM ${S()}.roles WHERE role_name = $1`, [n])).role_id
  const usuario = async (clave, r) => {
    const u = await uno(`INSERT INTO ${S()}.usuarios (user_name, user_password, role_id) VALUES ($1, 'x', $2) RETURNING user_id`, [`${sufijo}_${clave}`, await rol(r)])
    ids[clave] = u.user_id
    tokens[clave] = jwt.sign({ user_id: u.user_id, user_name: clave, role: r }, JWT_SECRET, { expiresIn: '1h' })
  }
  await usuario('dm', 'master'); await usuario('t1', 'trainer'); await usuario('t2', 'trainer')
  ids.A = (await uno(`INSERT INTO ${S()}.partida (nombre_partida, owner_partida) VALUES ($1, $2) RETURNING id_partida`, [sufijo, ids.dm])).id_partida
  for (const [clave, user] of [['P1', 't1'], ['P2', 't2']]) {
    const up = await uno(`INSERT INTO ${S()}.usuarios_partida (user_id, id_partida) VALUES ($1, $2) RETURNING id_usuarios_partida`, [ids[user], ids.A])
    ids[clave] = (await uno(`INSERT INTO ${S()}.personaje (id_usuario_partida, nombre_personaje, personaje_hp, personaje_current_hp) VALUES ($1, $2, 20, 20) RETURNING id_personaje`, [up.id_usuarios_partida, clave])).id_personaje
  }
  await new Promise(r => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}/api`
})
after(async () => {
  if (server) await new Promise(r => server.close(r))
  setTimeout(() => process.exit(0), 200).unref()
})
const caso = (nombre, fn) => test(nombre, async (t) => {
  if (!disponible) return t.skip('sin base de datos de pruebas (npm run test:db)')
  await fn()
})

caso('la vida por diferencia la suma el servidor y dos cambios a la vez no se pisan', async () => {
  const ruta = `/personaje/${ids.P1}/combate`
  // El DM quita 5 y el jugador quita 3 "a la vez": tienen que quedar 12, no 15 ni 17
  const [a, b] = await Promise.all([pedir('dm', 'PATCH', ruta, { delta_hp: -5 }), pedir('t1', 'PATCH', ruta, { delta_hp: -3 })])
  assert.equal(a.status, 200); assert.equal(b.status, 200)
  const fila = await uno(`SELECT personaje_current_hp FROM ${S()}.personaje WHERE id_personaje = $1`, [ids.P1])
  assert.equal(fila.personaje_current_hp, 12)
  // No baja de 0
  assert.equal((await pedir('dm', 'PATCH', ruta, { delta_hp: -99 })).json.personaje_current_hp, 0)
  // Curar respeta el tope
  assert.equal((await pedir('dm', 'PATCH', ruta, { delta_hp: 50, tope_hp: 20 })).json.personaje_current_hp, 20)
  // El valor a secas sigue funcionando
  assert.equal((await pedir('t1', 'PATCH', ruta, { current_hp: 7 })).json.personaje_current_hp, 7)
})

caso('el clima guarda quién lo provocó y lo olvida al cambiar', async () => {
  const meta = { causante: { nombre: 'Tyranitar', nivel: 8, tipos: ['Rock', 'Dark', 'Sobra'] } }
  let r = await pedir('dm', 'PATCH', `/partida/${ids.A}/clima`, { clima: 'arena', meta })
  assert.equal(r.json.clima, 'arena')
  assert.deepEqual(r.json.meta.causante, { nombre: 'Tyranitar', nivel: 8, tipos: ['Rock', 'Dark'] })
  assert.deepEqual((await pedir('t1', 'GET', `/partida/${ids.A}/clima`)).json.meta.causante.nivel, 8)
  r = await pedir('dm', 'PATCH', `/partida/${ids.A}/clima`, { clima: 'sol' })
  assert.equal(r.json.meta, null)
  r = await pedir('dm', 'PATCH', `/partida/${ids.A}/clima`, { clima: null, meta })
  assert.equal(r.json.clima, null); assert.equal(r.json.meta, null)
})

caso('casillas de acción: cada quien las suyas, y se vacían al empezar su turno', async () => {
  // Sin combate no hay casillas
  assert.equal((await pedir('t1', 'PATCH', `/partida/${ids.A}/iniciativa/acciones`, { accion: true })).status, 409)
  const participantes = [
    { clave: `u${ids.t1}`, user_id: ids.t1, personaje_id: ids.P1, nombre: 'P1', d20: 15, mod: 0, listo: true, total: 15 },
    { clave: `u${ids.t2}`, user_id: ids.t2, personaje_id: ids.P2, nombre: 'P2', d20: 10, mod: 0, listo: true, total: 10 },
  ]
  await pedir('dm', 'PUT', `/partida/${ids.A}/iniciativa`, { iniciativa: { estado: 'activa', ronda: 1, turno: 0, participantes } })
  let r = await pedir('t1', 'PATCH', `/partida/${ids.A}/iniciativa/acciones`, { accion: true, reaccion: true })
  assert.equal(r.status, 200)
  assert.deepEqual(r.json.iniciativa.acciones[`u${ids.t1}`], { accion: true, reaccion: true })
  // t2 marca la suya sin tocar la de t1
  r = await pedir('t2', 'PATCH', `/partida/${ids.A}/iniciativa/acciones`, { reaccion: true })
  assert.equal(r.json.iniciativa.acciones[`u${ids.t1}`].accion, true)
  assert.equal(r.json.iniciativa.acciones[`u${ids.t2}`].reaccion, true)
  assert.equal((await pedir('t1', 'PATCH', `/partida/${ids.A}/iniciativa/acciones`, { inventada: true })).status, 400)
  // Pasa el turno a t2: sus casillas se vacían; las de t1 siguen como estaban
  r = await pedir('t1', 'PATCH', `/partida/${ids.A}/iniciativa/turno`, { direccion: 'siguiente' })
  assert.equal(r.json.iniciativa.turno, 1)
  assert.equal(r.json.iniciativa.acciones[`u${ids.t2}`].reaccion, false)
  assert.equal(r.json.iniciativa.acciones[`u${ids.t1}`].accion, true)
})

caso('efectos con duración: se cuentan por rondas, caducan solos y los quita quien los puso o el DM', async () => {
  // Ronda 1, turno 1 (el de t2). Un efecto de 1 ronda: se va en la ronda 2 al llegar al turno 1
  let r = await pedir('t2', 'POST', `/partida/${ids.A}/efectos`, { nombre: 'Growl', descripcion: 'x', objetivo_clave: 'campo-1', objetivo_nombre: 'Pikachu', rondas: 1 })
  assert.equal(r.status, 201)
  assert.equal(r.json.ronda_fin, 2); assert.equal(r.json.turno_origen, 1)
  const idGrowl = r.json.id_efecto
  // El mismo sobre el mismo objetivo se renueva, no se duplica
  await pedir('t2', 'POST', `/partida/${ids.A}/efectos`, { nombre: 'growl', objetivo_clave: 'campo-1', rondas: 1 })
  r = await pedir('t1', 'GET', `/partida/${ids.A}/efectos`)
  assert.equal(r.json.length, 1)
  assert.notEqual(r.json[0].id_efecto, idGrowl)
  // Otro de 10 rondas, de t1
  const largo = (await pedir('t1', 'POST', `/partida/${ids.A}/efectos`, { nombre: 'Reflect', objetivo_clave: `pj-${ids.P1}`, rondas: 10 })).json
  assert.equal((await pedir('t1', 'POST', `/partida/${ids.A}/efectos`, { nombre: '', objetivo_clave: 'x' })).status, 400)
  // t2 no puede quitar el de t1; el DM sí
  assert.equal((await pedir('t2', 'DELETE', `/partida/${ids.A}/efectos/${largo.id_efecto}`)).status, 404)
  // Turno → ronda 2 turno 0: Growl sigue. Turno → ronda 2 turno 1: Growl caduca
  await pedir('dm', 'PATCH', `/partida/${ids.A}/iniciativa/turno`, { direccion: 'siguiente' })
  assert.equal((await pedir('t1', 'GET', `/partida/${ids.A}/efectos`)).json.length, 2)
  await pedir('dm', 'PATCH', `/partida/${ids.A}/iniciativa/turno`, { direccion: 'siguiente' })
  r = await pedir('t1', 'GET', `/partida/${ids.A}/efectos`)
  assert.deepEqual(r.json.map(e => e.efecto_nombre), ['Reflect'])
  assert.equal((await pedir('dm', 'DELETE', `/partida/${ids.A}/efectos/${largo.id_efecto}`)).status, 204)
  // Al cerrar la iniciativa se van los que llevaban cuenta de rondas
  await pedir('t1', 'POST', `/partida/${ids.A}/efectos`, { nombre: 'Haze', objetivo_clave: 'campo-2', rondas: 5 })
  await pedir('dm', 'PUT', `/partida/${ids.A}/iniciativa`, { iniciativa: null })
  assert.equal((await pedir('t1', 'GET', `/partida/${ids.A}/efectos`)).json.length, 0)
})
