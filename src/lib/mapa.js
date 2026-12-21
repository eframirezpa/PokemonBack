// Geometría del mapa de combate. Todo va por casillas: la imagen se calibra
// una vez y de ahí en adelante se habla de (columna, fila).
//
// El front tiene lo mismo en front/src/lib/mapa.js: el cliente dibuja con
// estas reglas y el servidor valida con ellas. Si cambia una, cambia la otra.

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN)

// Una casilla de menos de 8 px de imagen no se puede ni tocar
const CELDA_MIN = 8
// Tope de casillas por lado: un mapa mal calibrado no debe poder pedir un
// tablero de un millón de casillas
const LADO_MAX = 400

/**
 * Deja la calibración en forma, o null si no vale.
 * El desplazamiento se guarda siempre menor que una casilla: correr la
 * cuadrícula una casilla entera es la misma cuadrícula.
 */
const sanearCalibracion = ({ ancho, alto, celda, offsetX = 0, offsetY = 0, ftCelda = 5 }) => {
  const a = Math.round(num(ancho)), h = Math.round(num(alto)), c = num(celda)
  const ft = Math.round(num(ftCelda))
  if (!(a > 0) || !(h > 0) || !(c >= CELDA_MIN) || !(ft > 0)) return null
  const mod = (v) => { const n = num(v); return Number.isFinite(n) ? ((n % c) + c) % c : 0 }
  const cal = { ancho: a, alto: h, celda: c, offsetX: mod(offsetX), offsetY: mod(offsetY), ftCelda: ft }
  const { cols, filas } = dimensiones(cal)
  if (cols < 1 || filas < 1 || cols > LADO_MAX || filas > LADO_MAX) return null
  return cal
}

/** Cuántas casillas ENTERAS caben. Las cortadas por el borde no cuentan. */
const dimensiones = ({ ancho, alto, celda, offsetX = 0, offsetY = 0 }) => ({
  cols:  Math.max(0, Math.floor((ancho - offsetX) / celda + 1e-9)),
  filas: Math.max(0, Math.floor((alto - offsetY) / celda + 1e-9)),
})

const esCasilla = (v) => Number.isInteger(v) && v >= 0

/** ¿La casilla existe en este mapa? */
const dentro = (cal, col, fila) => {
  const { cols, filas } = dimensiones(cal)
  return esCasilla(col) && esCasilla(fila) && col < cols && fila < filas
}

// Cuántas casillas mide por lado una criatura según su talla (5e). Lo que no
// se conozca ("Varies", vacío) ocupa una, como un Medium.
const LADOS = { large: 2, huge: 3, gargantuan: 4 }
const ladoDeTalla = (talla) => LADOS[String(talla || '').trim().toLowerCase()] || 1

/** ¿Cabe entero en el mapa un token de ese lado con la esquina en (col, fila)? */
const cabe = (cal, col, fila, lado = 1) => dentro(cal, col, fila) && dentro(cal, col + lado - 1, fila + lado - 1)

/** ¿Se pisan dos tokens? Cada uno es { col, fila, lado } (su esquina y su tamaño). */
const seSolapan = (a, b) => {
  const la = a.lado || 1, lb = b.lado || 1
  return a.col < b.col + lb && b.col < a.col + la && a.fila < b.fila + lb && b.fila < a.fila + la
}

/**
 * Distancia en pies entre dos casillas. Regla base de 5e: la diagonal cuesta
 * lo mismo que un paso recto, así que manda el eje más largo.
 */
const distanciaFt = (a, b, ftCelda = 5) =>
  Math.max(Math.abs(a.col - b.col), Math.abs(a.fila - b.fila)) * ftCelda

module.exports = { CELDA_MIN, LADO_MAX, sanearCalibracion, dimensiones, dentro, distanciaFt, ladoDeTalla, cabe, seSolapan }
