const test = require('node:test')
const assert = require('node:assert')
const { sanearCalibracion, dimensiones, dentro, distanciaFt, ladoDeTalla, cabe, seSolapan } = require('../src/lib/mapa')

test('solo cuentan las casillas enteras', () => {
  assert.deepStrictEqual(dimensiones({ ancho: 1000, alto: 500, celda: 50 }), { cols: 20, filas: 10 })
  // 30 px de margen: la última columna ya no cabe entera
  assert.deepStrictEqual(dimensiones({ ancho: 1000, alto: 500, celda: 50, offsetX: 30, offsetY: 10 }), { cols: 19, filas: 9 })
})

test('una casilla decimal que cabe justa no pierde la última por redondeo', () => {
  assert.strictEqual(dimensiones({ ancho: 1024, alto: 1024, celda: 1024 / 30 }).cols, 30)
})

test('el desplazamiento se guarda menor que una casilla', () => {
  const c = sanearCalibracion({ ancho: 1000, alto: 500, celda: 50, offsetX: 130, offsetY: -10 })
  assert.strictEqual(c.offsetX, 30)
  assert.strictEqual(c.offsetY, 40)
})

test('calibraciones que no valen', () => {
  assert.strictEqual(sanearCalibracion({ ancho: 1000, alto: 500, celda: 4 }), null)       // casilla diminuta
  assert.strictEqual(sanearCalibracion({ ancho: 0, alto: 500, celda: 50 }), null)
  assert.strictEqual(sanearCalibracion({ ancho: 1000, alto: 40, celda: 50 }), null)       // no cabe ni una fila
  assert.strictEqual(sanearCalibracion({ ancho: 8000, alto: 8000, celda: 8 }), null)      // tablero desmedido
  assert.strictEqual(sanearCalibracion({ ancho: 'x', alto: 500, celda: 50 }), null)
})

test('dentro: solo casillas enteras que existen', () => {
  const cal = { ancho: 1000, alto: 500, celda: 50 }
  assert.ok(dentro(cal, 0, 0))
  assert.ok(dentro(cal, 19, 9))
  assert.ok(!dentro(cal, 20, 0))
  assert.ok(!dentro(cal, 0, 10))
  assert.ok(!dentro(cal, -1, 0))
  assert.ok(!dentro(cal, 1.5, 0))
})

test('la diagonal cuesta lo mismo que un paso recto', () => {
  assert.strictEqual(distanciaFt({ col: 0, fila: 0 }, { col: 3, fila: 0 }), 15)
  assert.strictEqual(distanciaFt({ col: 0, fila: 0 }, { col: 3, fila: 3 }), 15)
  assert.strictEqual(distanciaFt({ col: 2, fila: 5 }, { col: 6, fila: 3 }), 20)
  assert.strictEqual(distanciaFt({ col: 0, fila: 0 }, { col: 0, fila: 0 }), 0)
})

test('lado según la talla: hasta Medium una casilla, luego 2, 3 y 4', () => {
  assert.deepStrictEqual(['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan', 'Varies', null, ' large '].map(ladoDeTalla), [1, 1, 1, 2, 3, 4, 1, 1, 2])
})

test('un token grande tiene que caber entero', () => {
  const cal = { ancho: 1000, alto: 500, celda: 50 }   // 20 x 10
  assert.ok(cabe(cal, 18, 8, 2))
  assert.ok(!cabe(cal, 19, 8, 2))
  assert.ok(!cabe(cal, 18, 9, 2))
  assert.ok(cabe(cal, 16, 6, 4))
  assert.ok(!cabe(cal, 17, 6, 4))
})

test('dos tokens se pisan si comparten alguna casilla', () => {
  const grande = { col: 4, fila: 4, lado: 2 }
  assert.ok(seSolapan(grande, { col: 5, fila: 5 }))
  assert.ok(seSolapan({ col: 3, fila: 3, lado: 2 }, grande))
  assert.ok(!seSolapan(grande, { col: 6, fila: 4 }))
  assert.ok(!seSolapan(grande, { col: 3, fila: 5 }))
  assert.ok(!seSolapan({ col: 0, fila: 0 }, { col: 1, fila: 0 }))
})
