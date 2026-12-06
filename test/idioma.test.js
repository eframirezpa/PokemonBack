const test = require('node:test')
const assert = require('node:assert/strict')
const { normalizarIdioma, idiomaDeCabecera } = require('../src/lib/idioma')

test('normalizarIdioma: solo es y en, con o sin región', () => {
  assert.equal(normalizarIdioma('en-US'), 'en')
  assert.equal(normalizarIdioma('ES'), 'es')
  assert.equal(normalizarIdioma('fr'), null)
  assert.equal(normalizarIdioma(null), null)
})

test('idiomaDeCabecera: el primero que se entienda, español si ninguno', () => {
  assert.equal(idiomaDeCabecera('en'), 'en')
  assert.equal(idiomaDeCabecera('fr-FR,fr;q=0.9,en;q=0.8'), 'en')
  assert.equal(idiomaDeCabecera('de'), 'es')
  assert.equal(idiomaDeCabecera(undefined), 'es')
})
