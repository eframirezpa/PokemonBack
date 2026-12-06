const test = require('node:test')
const assert = require('node:assert')
const { CAMPOS, filasTraducibles, condicionBusqueda, agregarTraducciones } = require('../src/lib/traduccion')

test('filasTraducibles encuentra filas a cualquier profundidad', () => {
  const n = (cuerpo, t) => filasTraducibles(cuerpo).get(t)?.length ?? 0
  assert.strictEqual(n([{ feat_id: 1, feat_benefits: 'a' }, { otro: 2 }], 'feats'), 1)
  assert.strictEqual(n({ data: [{ feat_id: 1, feat_notes: 'a' }, { feat_id: 2, feat_notes: 'b' }], total: 2 }, 'feats'), 2)
  // Un Pokémon con sus habilidades y la mochila con items
  const poke = { pokemon_id: 4, pokemon_description: 'x', abilities: [{ ability_id: 9, ability_description: 'y' }], mochila: { items: [{ item_id: 3, item_name: 'Potion' }] } }
  assert.strictEqual(n(poke, 'pokemon'), 1)
  assert.strictEqual(n(poke, 'abilities'), 1)
  assert.strictEqual(n(poke, 'items'), 1)
  // Solo el id, sin textos: no es fila traducible
  assert.strictEqual(n({ feat_id: 7 }, 'feats'), 0)
  assert.strictEqual(filasTraducibles({ error: 'x' }).size, 0)
})

test('en inglés no consulta nada: el original ya es el inglés', async () => {
  const cuerpo = { feat_id: 1, feat_benefits: 'x' }
  assert.strictEqual(await agregarTraducciones(cuerpo, 'en'), cuerpo)
  assert.strictEqual(cuerpo.tr, undefined)
})

test('los nombres de Pokémon, movimientos, habilidades, feats y paths no se traducen', () => {
  for (const [t, c] of [['pokemon', 'pokemon_name'], ['moves', 'move_name'], ['abilities', 'ability_name'], ['feats', 'feat_name'], ['paths', 'path_name']]) {
    assert.ok(!CAMPOS[t].campos.includes(c), `${t}.${c}`)
  }
})

test('la búsqueda por nombre mira el original y la traducción', () => {
  const sql = condicionBusqueda('items', '$1', 'i')
  assert.match(sql, /i\.item_name ILIKE \$1/)
  assert.match(sql, /tr_b\.texto ILIKE \$1/)
  assert.throws(() => condicionBusqueda('moves', '$1'))
})
