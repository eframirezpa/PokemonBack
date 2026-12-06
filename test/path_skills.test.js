const { test } = require('node:test')
const assert = require('node:assert/strict')
const { resolverSkillsDeRuta } = require('../src/lib/path_skills')

test('resolverSkillsDeRuta: sin propia usa la general', () => {
  const r = resolverSkillsDeRuta([{ skill: 'Insight', nivel: 15, pokemon_id: null }], 7)
  assert.deepEqual(r, [{ skill: 'Insight', nivel: 15, propia: false }])
})

test('resolverSkillsDeRuta: la propia del Pokémon reemplaza a la general del mismo nivel', () => {
  const r = resolverSkillsDeRuta([
    { skill: 'Insight', nivel: 15, pokemon_id: null },
    { skill: 'Stealth', nivel: 15, pokemon_id: 7 },
  ], 7)
  assert.deepEqual(r, [{ skill: 'Stealth', nivel: 15, propia: true }])
})

test('resolverSkillsDeRuta: la propia de OTRO Pokémon no cuenta', () => {
  const r = resolverSkillsDeRuta([
    { skill: 'Stealth', nivel: 15, pokemon_id: 8 },
    { skill: 'Insight', nivel: 15, pokemon_id: null },
  ], 7)
  assert.deepEqual(r, [{ skill: 'Insight', nivel: 15, propia: false }])
})

test('resolverSkillsDeRuta: sin filas no da nada', () => {
  assert.deepEqual(resolverSkillsDeRuta([], 7), [])
})
