const { test } = require('node:test')
const assert = require('node:assert/strict')
const { recuperacionDe, esClaveDeRuta } = require('../src/lib/path_usos')
const { maximoEnProsa } = require('../src/lib/recurso_formula')

// BD de mentira: stats con WIS 14 y DEX 8; proficiencia 4
const run = async (sql) => ({
  rows: [sql.includes('personaje_stats')
    ? { personaje_wis: 14, personaje_wis_bonus: 0, personaje_dex: 8, personaje_dex_bonus: 0 }
    : { personaje_prof: 4 }],
})

test('recuperacionDe: corto solo si lo dice', () => {
  assert.equal(recuperacionDe('short rest'), 'short rest')
  assert.equal(recuperacionDe('long rest'), 'long rest')
  assert.equal(recuperacionDe(''), 'long rest')
})

test('esClaveDeRuta: distingue las de ruta del Tracker', () => {
  assert.equal(esClaveDeRuta('ruta-16'), true)
  assert.equal(esClaveDeRuta('tracker'), false)
})

test('maximoEnProsa: nombre completo de la característica y piso en la fórmula (Spirit)', async () => {
  assert.equal(await maximoEnProsa('1 + Wisdom modifier, minimum 1', 1, '', run), 3)
})

test('maximoEnProsa: proficiencia (Pokéchef)', async () => {
  assert.equal(await maximoEnProsa('proficiency modifier', 1, '', run), 4)
})

test('maximoEnProsa: la forma de tres letras sigue igual y respeta el piso del límite', async () => {
  assert.equal(await maximoEnProsa('1 + Dex modifier', 1, 'minimum 1', run), 1)
  assert.equal(await maximoEnProsa('1 + Dex modifier', 1, '', run), 0)
})

test('maximoEnProsa: término desconocido no inventa un número', async () => {
  assert.equal(await maximoEnProsa('2 + luck', 1, '', run), null)
})
