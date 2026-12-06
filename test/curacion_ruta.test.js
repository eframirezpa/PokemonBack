const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseDados } = require('../src/lib/curacion_ruta')

test('parseDados: dados de la golosina del Pokéchef por nivel', () => {
  assert.deepEqual(parseDados('2d4+2'),  { n: 2, caras: 4, mod: 2, min: 4, max: 10 })
  assert.deepEqual(parseDados('4d12+10'), { n: 4, caras: 12, mod: 10, min: 14, max: 58 })
  assert.deepEqual(parseDados('3d10'),   { n: 3, caras: 10, mod: 0, min: 3, max: 30 })
  assert.equal(parseDados('proficiency'), null)
})
