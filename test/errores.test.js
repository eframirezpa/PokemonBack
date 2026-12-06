const { test } = require('node:test')
const assert = require('node:assert')
const { CATALOGO, reconocer, traducirError, conErroresTraducidos } = require('../src/lib/errores')

const vars = (s) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]).sort()

test('cada error tiene es y en, sin vacíos y con las mismas variables', () => {
  for (const [code, t] of Object.entries(CATALOGO)) {
    assert.ok(/^[A-Z0-9_]+$/.test(code), code)
    assert.ok(t.es?.trim() && t.en?.trim(), code)
    assert.deepStrictEqual(vars(t.en), vars(t.es), code)
  }
})

test('ningún texto en español se repite con otro code', () => {
  const vistos = new Map()
  for (const [code, t] of Object.entries(CATALOGO)) {
    assert.ok(!vistos.has(t.es), `${code} repite a ${vistos.get(t.es)}`)
    vistos.set(t.es, code)
  }
})

test('traduce un error fijo y le pone code', () => {
  assert.deepStrictEqual(traducirError('Partida no encontrada', 'en'), { error: 'Game not found', code: 'PARTIDA_NO_ENCONTRADA' })
  assert.deepStrictEqual(traducirError('Partida no encontrada', 'es'), { error: 'Partida no encontrada', code: 'PARTIDA_NO_ENCONTRADA' })
})

test('traduce un error con variables', () => {
  const r = traducirError('La tirada debe estar entre 2 y 12', 'en')
  assert.strictEqual(r.error, 'The roll must be between 2 and 12')
  assert.ok(reconocer('Ese tipo de NPC va del nivel 1 al 5'))
})

test('lo que no conoce lo deja igual y sin code', () => {
  assert.deepStrictEqual(traducirError('duplicate key value', 'en'), { error: 'duplicate key value' })
})

test('el middleware cambia body.error según req.idioma y respeta un code propio', () => {
  let enviado
  const res = { json: (b) => { enviado = b; return b } }
  conErroresTraducidos({ idioma: 'en' }, res, () => {})
  res.json({ error: 'No es tu turno', extra: 1 })
  assert.deepStrictEqual(enviado, { error: "It's not your turn", extra: 1, code: 'NO_TURNO' })
  res.json({ error: 'No es tu turno', code: 'PROPIO' })
  assert.strictEqual(enviado.code, 'PROPIO')
  res.json([1, 2])
  assert.deepStrictEqual(enviado, [1, 2])
})
