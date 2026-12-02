// NPC con ficha contra la base de pruebas (npm run test:db): crear desde una
// plantilla, la ficha completa, editar, y que nadie más que su DM la vea.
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
  try {
    db = require('../../src/config/db')
    // Sin las plantillas no hay nada que probar (base de pruebas vieja: npm run test:db)
    const { rows } = await db.query(`SELECT npc_monster_id FROM ${S()}.npc_monster WHERE npc_monster_name_id = 'bandit-lv-11-16'`)
    if (!rows.length) { disponible = false; return }
    ids.tipo = rows[0].npc_monster_id
  } catch { disponible = false; return }
  const app = require('../../src/app')
  const { JWT_SECRET } = require('../../src/config/jwt')
  const sufijo = `n${Date.now()}`
  const rol = async (n) => (await uno(`SELECT role_id FROM ${S()}.roles WHERE role_name = $1`, [n])).role_id
  const usuario = async (clave, r) => {
    const u = await uno(`INSERT INTO ${S()}.usuarios (user_name, user_password, role_id) VALUES ($1, 'x', $2) RETURNING user_id`, [`${sufijo}_${clave}`, await rol(r)])
    ids[clave] = u.user_id
    tokens[clave] = jwt.sign({ user_id: u.user_id, user_name: clave, role: r }, JWT_SECRET, { expiresIn: '1h' })
  }
  await usuario('dm', 'master'); await usuario('dm2', 'master'); await usuario('t1', 'trainer')
  ids.A = (await uno(`INSERT INTO ${S()}.partida (nombre_partida, owner_partida) VALUES ($1, $2) RETURNING id_partida`, [sufijo, ids.dm])).id_partida
  await new Promise(r => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}/api`
})
after(async () => {
  if (server) await new Promise(r => server.close(r))
  setTimeout(() => process.exit(0), 200).unref()
})
const caso = (nombre, fn) => test(nombre, async (t) => {
  if (!disponible) return t.skip('sin base de datos de pruebas con plantillas de NPC (npm run test:db)')
  await fn()
})

caso('los tipos traen su rango de niveles y solo los ve un máster', async () => {
  const r = await pedir('dm', 'GET', '/master/npc/tipos')
  assert.equal(r.status, 200)
  const t = r.json.find(x => x.npc_monster_id === ids.tipo)
  assert.equal(t.nivel_min, 11); assert.equal(t.nivel_max, 16)
  assert.equal((await pedir('t1', 'GET', '/master/npc/tipos')).status, 403)
})

caso('la sugerencia tira la vida con la fórmula del tipo y solo acepta niveles de su rango', async () => {
  const r = await pedir('dm', 'GET', `/master/npc/sugerencia?id_npc_monster=${ids.tipo}&level=12`)
  assert.equal(r.status, 200)
  // 20d8 + (3 × 12): entre 56 y 196
  assert.deepEqual(r.json.hp_rango, { min: 56, max: 196 })
  assert.ok(r.json.hp >= 56 && r.json.hp <= 196)
  assert.equal(r.json.ficha.ac, 16); assert.equal(r.json.ficha.prof, 3)
  assert.ok(r.json.apodo); assert.match(r.json.avatar, /^face\d+\.png$/)
  assert.equal((await pedir('dm', 'GET', `/master/npc/sugerencia?id_npc_monster=${ids.tipo}&level=5`)).status, 400)
  assert.equal((await pedir('dm', 'GET', '/master/npc/sugerencia?id_npc_monster=999999&level=5')).status, 404)
  // Sin tipo: solo nombre y cara (el botón de "otro nombre")
  const suelto = await pedir('dm', 'GET', '/master/npc/sugerencia')
  assert.ok(suelto.json.apodo); assert.equal(suelto.json.hp, undefined)
})

caso('crear con lo mínimo toma la ficha de la plantilla', async () => {
  const r = await pedir('dm', 'POST', '/master/npc', { id_npc_monster: ids.tipo, level: 13, apodo: 'Jonas Kahnwald' })
  assert.equal(r.status, 201)
  const n = r.json
  ids.npc = n.id_master_npc
  assert.equal(n.master_npc_level, 13); assert.equal(n.master_npc_ac, 16); assert.equal(n.master_npc_prof, 3)
  assert.equal(n.master_npc_initiative, 6); assert.equal(n.master_npc_speed, 30)
  assert.ok(n.master_npc_hp >= 59 && n.master_npc_hp <= 199); assert.equal(n.master_npc_current_hp, n.master_npc_hp)
  assert.equal(n.stats.npc_dex, 16); assert.equal(n.stats.npc_stats_dex_prof, true); assert.equal(n.stats.npc_stats_str_prof, false)
  assert.equal(n.skills.length, 18)
  const sigilo = n.skills.find(s => s.skill_name === 'Stealth')
  assert.equal(sigilo.npc_skill_pref, true); assert.equal(sigilo.npc_skill_expert, true)
  assert.equal(n.skills.find(s => s.skill_name === 'Arcana').npc_skill_pref, false)
  // Las acciones no se copian: se leen de la plantilla
  assert.match(n.monster.npc_monster_action_2, /Tactical Knife/)
  assert.deepEqual(n.feats, [])
})

caso('no se crea sin tipo, sin nombre ni con un nivel fuera del rango del tipo', async () => {
  assert.equal((await pedir('dm', 'POST', '/master/npc', { id_npc_monster: ids.tipo, level: 4, apodo: 'x' })).status, 400)
  assert.equal((await pedir('dm', 'POST', '/master/npc', { id_npc_monster: ids.tipo, level: 17, apodo: 'x' })).status, 400)
  assert.equal((await pedir('dm', 'POST', '/master/npc', { level: 12, apodo: 'x' })).status, 400)
  assert.equal((await pedir('dm', 'POST', '/master/npc', { id_npc_monster: ids.tipo, level: 12, apodo: '  ' })).status, 400)
})

caso('editar guarda vida, stats, salvaciones y habilidades; tipo y nivel no cambian', async () => {
  const r = await pedir('dm', 'PATCH', `/master/npc/${ids.npc}`, {
    apodo: 'Jonas editado', avatar: 'face3.png', hp: 40, ac: 18, prof: 4, initiative: 2, speed: 40, notas: 'Trabaja para Adam',
    id_npc_monster: 1, level: 1,
    stats: { str: 18, dex: 99 }, saves: { str: true, dex: false },
    skills: [{ id_skill: 4, pref: true, expert: false, bonus: 2 }, { id_skill: 17, expert: true }],
  })
  assert.equal(r.status, 200)
  const n = r.json
  assert.equal(n.master_npc_apodo, 'Jonas editado'); assert.equal(n.master_npc_notas, 'Trabaja para Adam')
  assert.equal(n.master_npc_hp, 40); assert.equal(n.master_npc_current_hp, 40)   // la actual se recorta a la nueva máxima
  assert.equal(n.master_npc_ac, 18); assert.equal(n.master_npc_prof, 4); assert.equal(n.master_npc_speed, 40)
  assert.equal(n.id_npc_monster, ids.tipo); assert.equal(n.master_npc_level, 13)
  // 99 se topa a 30; lo que no vino (CON…) se queda como estaba
  assert.equal(n.stats.npc_str, 18); assert.equal(n.stats.npc_dex, 30); assert.equal(n.stats.npc_con, 14)
  assert.equal(n.stats.npc_stats_str_prof, true); assert.equal(n.stats.npc_stats_dex_prof, false); assert.equal(n.stats.npc_stats_int_prof, true)
  const de = (nombre) => n.skills.find(s => s.skill_name === nombre)
  assert.equal(de('Athletics').npc_skill_pref, true); assert.equal(de('Athletics').npc_skill_bonus, 2)
  // Experto sin marcar competente: queda competente también
  assert.equal(de('Stealth').npc_skill_pref, true); assert.equal(de('Stealth').npc_skill_expert, true)
  // Las habilidades se reemplazan enteras: Perception ya no está
  assert.equal(de('Perception').npc_skill_pref, false)
})

caso('la ficha de un NPC solo la lee y la toca su DM', async () => {
  assert.equal((await pedir('dm2', 'GET', `/master/npc/${ids.npc}`)).status, 404)
  assert.equal((await pedir('dm2', 'PATCH', `/master/npc/${ids.npc}`, { apodo: 'robado' })).status, 404)
  assert.equal((await pedir('dm2', 'DELETE', `/master/npc/${ids.npc}`)).status, 404)
  assert.equal((await pedir('t1', 'GET', `/master/npc/${ids.npc}`)).status, 403)
  assert.equal((await pedir('dm', 'GET', `/master/npc/${ids.npc}`)).json.master_npc_apodo, 'Jonas editado')
})

caso('en el campo, la mesa ve nombre y vida del NPC pero no su AC ni sus stats', async () => {
  const alta = await pedir('dm', 'POST', `/partida/${ids.A}/campo/npc`, { id_master_npc: ids.npc })
  assert.equal(alta.status, 201)
  const campo = await pedir('dm', 'GET', `/partida/${ids.A}/campo`)
  const n = campo.json.npcs.find(x => x.id_master_npc === ids.npc)
  assert.equal(n.master_npc_apodo, 'Jonas editado'); assert.equal(n.master_npc_hp, 40)
  assert.equal(n.master_npc_ac, undefined); assert.equal(n.stats, undefined); assert.equal(n.monster, undefined)
})

caso('borrar el NPC se lleva su ficha (stats, habilidades) y su sitio en el campo', async () => {
  assert.equal((await pedir('dm', 'DELETE', `/master/npc/${ids.npc}`)).status, 200)
  for (const tabla of ['master_npc_stats', 'master_npc_skill', 'master_npc_feat', 'master_campo']) {
    const { n } = await uno(`SELECT count(*)::int AS n FROM ${S()}.${tabla} WHERE id_master_npc = $1`, [ids.npc])
    assert.equal(n, 0, tabla)
  }
})
