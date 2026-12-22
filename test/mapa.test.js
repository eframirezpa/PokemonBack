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
  assert.strictEqual(distanciaFt({ col: 0, fila: 0 }, { col: 3, fila: 3 }), 20)   // 5-10-5
  assert.strictEqual(distanciaFt({ col: 2, fila: 5 }, { col: 6, fila: 3 }), 25)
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

// ── Etapa 3: capas por casilla (niebla y zonas) ──
const { leerCapa, escribirCapa, enCapa, capaEntera, pintarCapa, huellaEnCapa } = require('../src/lib/mapa')

test('una capa se pinta por rectángulos y va y vuelve de base64', () => {
  const cols = 5, filas = 3
  const bits = pintarCapa(null, cols, filas, { col: 1, fila: 1, ancho: 2, alto: 5 }, true)   // se recorta al tablero
  assert.ok(enCapa(bits, cols, 1, 1) && enCapa(bits, cols, 2, 2))
  assert.ok(!enCapa(bits, cols, 0, 1) && !enCapa(bits, cols, 3, 1) && !enCapa(bits, cols, 1, 0))
  const vuelta = leerCapa(escribirCapa(bits), cols, filas)
  assert.deepEqual([...vuelta], [...bits])
  const menos = pintarCapa(vuelta, cols, filas, { col: 1, fila: 1, ancho: 1, alto: 1 }, false)
  assert.ok(!enCapa(menos, cols, 1, 1) && enCapa(menos, cols, 2, 1))
  assert.ok(enCapa(bits, cols, 1, 1), 'pintar no toca la original')
})

test('una capa de otro tamaño de tablero no vale; sin capa no hay nada puesto', () => {
  assert.equal(leerCapa(escribirCapa(capaEntera(5, 3, true)), 10, 10), null)
  assert.equal(leerCapa(null, 5, 3), null)
  assert.equal(enCapa(null, 5, 0, 0), false)
  assert.ok(enCapa(capaEntera(5, 3, true), 5, 4, 2))
})

test('la huella de un token: toda revelada, o alguna casilla prohibida', () => {
  const bits = pintarCapa(null, 6, 6, { col: 0, fila: 0, ancho: 3, alto: 3 }, true)
  assert.ok(huellaEnCapa(bits, 6, 1, 1, 2, true))
  assert.ok(!huellaEnCapa(bits, 6, 2, 2, 2, true))
  assert.ok(huellaEnCapa(bits, 6, 2, 2, 2, false))
  assert.ok(!huellaEnCapa(bits, 6, 3, 3, 2, false))
})

// ── Etapa 4: movimiento por turno ──
const { velocidadFt, claveTurno, alcance } = require('../src/lib/mapa')

test('la velocidad es la más alta de la ficha, y la mitad si está paralizado', () => {
  assert.equal(velocidadFt(30), 30)
  assert.equal(velocidadFt(['30ft', '35ft', null, '']), 35)
  assert.equal(velocidadFt(['30ft', '35ft'], true), 17)
  assert.equal(velocidadFt([null, 'x']), 0)
  assert.equal(claveTurno({ ronda: 2, turno: 3 }), '2.3')
})

test('el alcance cuenta pasos en ocho direcciones y rodea lo que no deja pasar', () => {
  const libre = alcance({ cols: 5, filas: 5, desde: { col: 0, fila: 0 }, max: 2, paso: () => true })
  assert.equal(libre[1 * 5 + 1], 1)          // la primera diagonal cuesta un paso
  assert.equal(libre[2 * 5 + 2], -1)         // la segunda, dos (5-10-5): son tres pasos
  assert.equal(alcance({ cols: 5, filas: 5, desde: { col: 0, fila: 0 }, max: 3, paso: () => true })[2 * 5 + 2], 3)
  // Lo que arrastra del turno: si la próxima diagonal ya cuesta dos, y cómo queda al llegar
  const par = new Uint8Array(25)
  const sigue = alcance({ cols: 5, filas: 5, desde: { col: 0, fila: 0 }, max: 3, paso: () => true, diag: 1, par })
  assert.equal(sigue[1 * 5 + 1], 2); assert.equal(par[1 * 5 + 1], 0)
  assert.equal(sigue[2 * 5 + 2], 3); assert.equal(par[2 * 5 + 2], 1)
  assert.equal(libre[0 * 5 + 3], -1)         // tres pasos: fuera de alcance
  // Un muro en la columna 1 salvo la última fila
  const muro = alcance({ cols: 5, filas: 5, desde: { col: 0, fila: 0 }, max: 20, paso: (c, f) => c !== 1 || f === 4 })
  assert.equal(muro[0 * 5 + 1], -1)
  assert.equal(muro[0 * 5 + 2], 9)           // baja hasta el hueco y vuelve a subir: dos diagonales (1 + 2) y seis rectos
  const cerrado = alcance({ cols: 5, filas: 5, desde: { col: 0, fila: 0 }, max: 20, paso: (c) => c !== 1 })
  assert.equal(cerrado[0 * 5 + 2], -1)
})

test('alcance con terreno difícil: entrar cuesta el doble y se rodea si sale mejor', () => {
  const { alcance, velocidades, piesDeTurno } = require('../src/lib/mapa')
  // Franja difícil en la columna 2 de un tablero 5×1: 0→1 (1), →2 (3), →3 (4)
  let d = alcance({ cols: 5, filas: 1, desde: { col: 0, fila: 0 }, max: 4, paso: () => true, costo: (c) => (c === 2 ? 2 : 1) })
  assert.deepEqual([...d], [0, 1, 3, 4, -1])
  // Con hueco por la fila de abajo, rodear sale más barato que pisar lo difícil
  d = alcance({ cols: 3, filas: 2, desde: { col: 0, fila: 0 }, max: 5, paso: () => true, costo: (c, f) => (c === 1 && f === 0 ? 2 : 1) })
  assert.equal(d[2], 3)   // (2,0): por abajo son dos diagonales (1 + 2), lo mismo que pisar lo difícil
  assert.equal(d[1], 2)   // (1,0) difícil
  assert.deepEqual(velocidades([['Walking', '30ft'], ['Flying', 40], [null, null], ['walking', '20 ft']]), [{ modo: 'walking', ft: 30 }, { modo: 'flying', ft: 40 }])
  const v = [{ modo: 'walking', ft: 30 }, { modo: 'flying', ft: 45 }]
  assert.equal(piesDeTurno(v, 'walking'), 30)
  assert.equal(piesDeTurno(v, null), 45)                                   // sin modo, el más rápido
  assert.equal(piesDeTurno(v, 'flying', { mitad: true }), 22)
  assert.equal(piesDeTurno(v, 'flying', { mitad: true, corrio: true }), 44)
  assert.equal(piesDeTurno([], 'walking'), 0)
})
