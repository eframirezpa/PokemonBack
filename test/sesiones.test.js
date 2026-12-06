const test = require('node:test')
const assert = require('node:assert/strict')
const { resumir } = require('../src/lib/sesiones.js')

const base = Date.parse('2026-09-01T20:00:00Z')
const fila = (id, horas, tipo = null) => ({ id, time: new Date(base + horas * 3600000).toISOString(), tipo, texto: `linea ${id}` })

// Qué día cuenta como sesión (día local con 150+ líneas, antes de hoy) lo
// decide el SQL de services/partida_log.service.js; aquí se prueba el resumen.
const filas = [fila(1, 0, 'ataque'), fila(2, 1, 'captura'), fila(3, 3, 'item')]

test('sin filas no hay resumen', () => {
  assert.equal(resumir([]), null)
})

test('resumen: conteos por tipo y solo los destacados listados', () => {
  const r = resumir(filas.slice(0, 3))
  assert.equal(r.id_inicio, 1)
  assert.deepEqual(r.conteos, { ataque: 1, captura: 1, item: 1 })
  assert.deepEqual(r.destacados.map(d => d.tipo), ['captura'])
})
