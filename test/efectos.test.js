const { test } = require('node:test')
const assert = require('node:assert/strict')
const { rondasDeDuracion, caducidad, caducado, rondasRestantes, sanearCasillas, accionesAlEmpezarTurno } = require('../src/lib/efectos')

test('duración de poke5e a rondas (1 minuto = 10 rondas)', () => {
  assert.equal(rondasDeDuracion('1 minute'), 10)
  assert.equal(rondasDeDuracion('Concentration, up to 1 minute'), 10)
  assert.equal(rondasDeDuracion('10 minutes'), 100)
  assert.equal(rondasDeDuracion('3 rounds'), 3)
  assert.equal(rondasDeDuracion('1 round'), 1)
  assert.equal(rondasDeDuracion('1 hour'), 600)
  assert.equal(rondasDeDuracion('Instantaneous'), null)
  assert.equal(rondasDeDuracion(''), null)
  assert.equal(rondasDeDuracion(null), null)
})

test('sin combate activo no hay cuenta atrás', () => {
  assert.deepEqual(caducidad(null, 10), { ronda_fin: null, turno_origen: null })
  assert.deepEqual(caducidad({ estado: 'pidiendo', ronda: 1, turno: 0 }, 10), { ronda_fin: null, turno_origen: null })
  assert.deepEqual(caducidad({ estado: 'activa', ronda: 2, turno: 1 }, null), { ronda_fin: null, turno_origen: null })
})

test('un efecto caduca al llegar a su ronda en el turno de quien lo lanzó', () => {
  const e = caducidad({ estado: 'activa', ronda: 2, turno: 1 }, 3)
  assert.deepEqual(e, { ronda_fin: 5, turno_origen: 1 })
  assert.equal(caducado(e, 4, 3), false)
  assert.equal(caducado(e, 5, 0), false)   // misma ronda, antes de su turno
  assert.equal(caducado(e, 5, 1), true)
  assert.equal(caducado(e, 6, 0), true)
  assert.equal(rondasRestantes(e, 2), 3)
  assert.equal(rondasRestantes(e, 5), 0)
  assert.equal(rondasRestantes({ ronda_fin: null }, 5), null)
  assert.equal(caducado({ ronda_fin: null }, 99, 0), false)
})

test('casillas: solo las conocidas, y se vacían al empezar el turno', () => {
  assert.deepEqual(sanearCasillas({ accion: 1, reaccion: 0, otra: true }), { accion: true, reaccion: false })
  assert.deepEqual(sanearCasillas(null), {})
  const antes = { u1: { accion: true, reaccion: true }, u2: { accion: true } }
  const tras = accionesAlEmpezarTurno(antes, 'u1')
  assert.deepEqual(tras.u1, { accion: false, adicional: false, reaccion: false, movimiento: false })
  assert.deepEqual(tras.u2, { accion: true })
})
