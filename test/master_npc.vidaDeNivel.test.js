const { test } = require('node:test')
const assert = require('node:assert/strict')
const { rangoDeNivel, formulaVida, vidaDeNivel, rangoDeVida, leerSkill, fichaDePlantilla } = require('../src/lib/npc_monster')

// La plantilla "Bandit Lv 11–16" tal como está en npc_monster
const bandido = {
  npc_monster_name_id: 'bandit-lv-11-16', npc_monster_hit_points: '20d8 + (3 × Level)',
  npc_monster_armor_class: 16, npc_monster_proficiency_bonus: 3, npc_monster_initiative_bonus: 6, npc_monster_walk_speed_ft: 30,
  npc_monster_str: 8, npc_monster_dex: 16, npc_monster_con: 14, npc_monster_int: 17, npc_monster_wis: 12, npc_monster_cha: 16,
  npc_monster_str_save: -1, npc_monster_dex_save: 6, npc_monster_con_save: 2, npc_monster_int_save: 6, npc_monster_wis_save: 1, npc_monster_cha_save: 3,
  npc_monster_skill_1: 'Acrobatics +6', npc_monster_skill_2: 'Perception +4', npc_monster_skill_3: 'Stealth +9',
}
const skills = [
  { skill_id: 1, skill_name: 'Acrobatics', skill_related_ability: 'DEX' },
  { skill_id: 12, skill_name: 'Perception', skill_related_ability: 'WIS' },
  { skill_id: 17, skill_name: 'Stealth', skill_related_ability: 'DEX' },
]

test('rangoDeNivel: sale del identificador de la plantilla', () => {
  assert.deepEqual(rangoDeNivel({ npc_monster_name_id: 'bandit-lv-1-4' }), { min: 1, max: 4 })
  assert.deepEqual(rangoDeNivel(bandido), { min: 11, max: 16 })
  assert.deepEqual(rangoDeNivel({ npc_monster_name_id: 'bandit-lv-17-20' }), { min: 17, max: 20 })
  // Sin rango en el nombre vale para cualquier nivel
  assert.deepEqual(rangoDeNivel({ npc_monster_name_id: 'dragon' }), { min: 1, max: 20 })
})

test('formulaVida: las cuatro fórmulas de la tabla', () => {
  assert.deepEqual(formulaVida('2d8 + (1 × Level)'),  { dados: 2,  caras: 8, porNivel: 1, fijo: 0 })
  assert.deepEqual(formulaVida('8d8 + (2 × Level)'),  { dados: 8,  caras: 8, porNivel: 2, fijo: 0 })
  assert.deepEqual(formulaVida('20d8 + (3 × Level)'), { dados: 20, caras: 8, porNivel: 3, fijo: 0 })
  assert.deepEqual(formulaVida('26d8 + (4 × Level)'), { dados: 26, caras: 8, porNivel: 4, fijo: 0 })
})

test('formulaVida: otras formas razonables y lo que no se entiende', () => {
  assert.deepEqual(formulaVida('3d10 + (2 x level)'), { dados: 3, caras: 10, porNivel: 2, fijo: 0 })
  assert.deepEqual(formulaVida('4d6 + 8'), { dados: 4, caras: 6, porNivel: 0, fijo: 8 })
  assert.deepEqual(formulaVida('4d6'), { dados: 4, caras: 6, porNivel: 0, fijo: 0 })
  assert.deepEqual(formulaVida('45'), { dados: 0, caras: 0, porNivel: 0, fijo: 45 })
  assert.equal(formulaVida('muchísima'), null)
  assert.equal(formulaVida('2d8 + lo que sea'), null)
})

test('vidaDeNivel: dados de la plantilla más lo que suma el nivel', () => {
  // Con todos los dados en 1 y en 8 se ven los dos extremos
  assert.equal(vidaDeNivel({ npc_monster_hit_points: '2d8 + (1 × Level)' }, 3, () => 1), 2 + 3)
  assert.equal(vidaDeNivel({ npc_monster_hit_points: '2d8 + (1 × Level)' }, 3, () => 8), 16 + 3)
  assert.equal(vidaDeNivel(bandido, 15, () => 1), 20 + 45)
  assert.equal(vidaDeNivel({ npc_monster_hit_points: '26d8 + (4 × Level)' }, 20, () => 8), 208 + 80)
  assert.equal(vidaDeNivel({ npc_monster_hit_points: '???' }, 3), null)
})

test('vidaDeNivel: al azar cae siempre dentro de su rango', () => {
  for (const nivel of [11, 13, 16]) {
    const r = rangoDeVida(bandido, nivel)
    assert.deepEqual(r, { min: 20 + 3 * nivel, max: 160 + 3 * nivel })
    for (let i = 0; i < 30; i++) {
      const hp = vidaDeNivel(bandido, nivel)
      assert.ok(hp >= r.min && hp <= r.max, `nivel ${nivel}: ${hp} fuera de [${r.min}, ${r.max}]`)
    }
  }
})

test('leerSkill: competente, experto y ajuste a partir del texto', () => {
  // DEX 16 (+3), prof 3: +6 es competente, +9 experto
  assert.deepEqual(leerSkill('Acrobatics +6', skills, bandido), { id_skill: 1, pref: true, expert: false, bonus: 0 })
  assert.deepEqual(leerSkill('Stealth +9', skills, bandido), { id_skill: 17, pref: true, expert: true, bonus: 0 })
  // WIS 12 (+1): +4 es competente; +5 sería competente con 1 de ajuste; +2 solo ajuste
  assert.deepEqual(leerSkill('Perception +4', skills, bandido), { id_skill: 12, pref: true, expert: false, bonus: 0 })
  assert.deepEqual(leerSkill('Perception +5', skills, bandido), { id_skill: 12, pref: true, expert: false, bonus: 1 })
  assert.deepEqual(leerSkill('perception +2', skills, bandido), { id_skill: 12, pref: false, expert: false, bonus: 1 })
  assert.equal(leerSkill('Cocina +4', skills, bandido), null)
  assert.equal(leerSkill(null, skills, bandido), null)
})

test('fichaDePlantilla: stats, salvaciones competentes y habilidades', () => {
  const f = fichaDePlantilla(bandido, skills)
  assert.equal(f.ac, 16); assert.equal(f.prof, 3); assert.equal(f.initiative, 6); assert.equal(f.speed, 30)
  assert.deepEqual(f.stats, { str: 8, dex: 16, con: 14, int: 17, wis: 12, cha: 16 })
  // DEX +6 e INT +6 llevan la proficiencia; el resto es el modificador pelado
  assert.deepEqual(f.saves, { str: false, dex: true, con: false, int: true, wis: false, cha: false })
  assert.equal(f.skills.length, 3)
})
