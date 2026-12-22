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
 * Distancia en pies entre dos casillas con diagonales 5-10-5: la primera
 * diagonal cuesta un paso, la segunda dos, y así alternando.
 */
const distanciaFt = (a, b, ftCelda = 5) => {
  const dc = Math.abs(a.col - b.col), df = Math.abs(a.fila - b.fila)
  return (Math.max(dc, df) + Math.floor(Math.min(dc, df) / 2)) * ftCelda
}

/**
 * Casillas entre dos huellas ({ col, fila, lado }), de borde a borde y con diagonales 5-10-5:
 * 0 si se pisan, 1 si están pegadas (diagonal incluida)
 */
const casillasEntre = (a, b) => {
  const la = a.lado || 1, lb = b.lado || 1
  const hueco = (a0, an, b0, bn) => Math.max(0, b0 - (a0 + an - 1), a0 - (b0 + bn - 1))
  const dc = hueco(a.col, la, b.col, lb), df = hueco(a.fila, la, b.fila, lb)
  return Math.max(dc, df) + Math.floor(Math.min(dc, df) / 2)
}

// ── Figuras que el DM pinta sobre el mapa ──
const FORMAS = ['estrella', 'triangulo', 'circulo', 'cuadrado']
const MAX_FIGURAS = 80
/** La lista de figuras en forma (lo que no valga se descarta), o null si queda vacía */
const sanearFiguras = (lista, cols, filas) => {
  if (!Array.isArray(lista)) return null
  const out = []
  for (const f of lista.slice(0, MAX_FIGURAS)) {
    const col = Number(f?.col), fila = Number(f?.fila), ancho = Number(f?.ancho), alto = Number(f?.alto)
    if (!FORMAS.includes(f?.forma) || ![col, fila, ancho, alto].every(Number.isInteger)) continue
    if (ancho < 1 || alto < 1 || col < 0 || fila < 0 || col + ancho > cols || fila + alto > filas) continue
    if (!/^#[0-9a-f]{6}$/i.test(String(f.color || ''))) continue
    out.push({ id: String(f.id || `${col}.${fila}.${out.length}`).slice(0, 24), forma: f.forma, col, fila, ancho, alto, color: f.color, relleno: !!f.relleno })
  }
  return out.length ? out : null
}

// ── Capas por casilla (niebla, zonas prohibidas) ──
// Un bit por casilla, fila a fila, guardado en base64. `bits` es un Uint8Array
// o null (capa vacía: ningún bit puesto).

const bytesDeCapa = (cols, filas) => Math.ceil((cols * filas) / 8)

/** De base64 a bits; null si no hay nada guardado o no es de este tamaño de tablero */
const leerCapa = (b64, cols, filas) => {
  if (typeof b64 !== 'string' || !b64) return null
  const b = Buffer.from(b64, 'base64')
  return b.length === bytesDeCapa(cols, filas) ? new Uint8Array(b) : null
}

const escribirCapa = (bits) => (bits ? Buffer.from(bits).toString('base64') : null)

/** ¿Está puesto el bit de esa casilla? */
const enCapa = (bits, cols, col, fila) => {
  if (!bits) return false
  const i = fila * cols + col
  return ((bits[i >> 3] >> (i & 7)) & 1) === 1
}

/** La capa entera a un valor */
const capaEntera = (cols, filas, valor) => {
  const bits = new Uint8Array(bytesDeCapa(cols, filas))
  if (valor) for (let i = 0; i < cols * filas; i++) bits[i >> 3] |= 1 << (i & 7)
  return bits
}

/** Copia de la capa con un rectángulo { col, fila, ancho, alto } puesto a `valor` (se recorta al tablero) */
const pintarCapa = (bits, cols, filas, rect, valor) => {
  const out = bits ? Uint8Array.from(bits) : new Uint8Array(bytesDeCapa(cols, filas))
  const c0 = Math.max(0, rect.col), f0 = Math.max(0, rect.fila)
  const c1 = Math.min(cols, rect.col + rect.ancho), f1 = Math.min(filas, rect.fila + rect.alto)
  for (let f = f0; f < f1; f++) for (let c = c0; c < c1; c++) {
    const i = f * cols + c
    if (valor) out[i >> 3] |= 1 << (i & 7)
    else out[i >> 3] &= ~(1 << (i & 7))
  }
  return out
}

/** ¿Todas las casillas que ocupa un token tienen el bit puesto? / ¿alguna? */
const huellaEnCapa = (bits, cols, col, fila, lado, todas) => {
  let alguna = false, toda = true
  for (let f = fila; f < fila + lado; f++) for (let c = col; c < col + lado; c++) {
    if (enCapa(bits, cols, c, f)) alguna = true
    else toda = false
  }
  return todas ? toda : alguna
}

// ── Movimiento por turno (etapa 4) ──

/**
 * Velocidad en pies a partir de lo que haya en la ficha: números o textos como
 * "30ft". Con varias (caminar, volar, nadar) cuenta la más alta, hasta que en
 * la etapa 6 se pueda elegir. `mitad`: Paralizado se mueve a la mitad.
 */
const velocidadFt = (valores, mitad = false) => {
  const ns = (Array.isArray(valores) ? valores : [valores])
    .map(v => (typeof v === 'number' ? v : parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10)))
    .filter(n => Number.isFinite(n) && n > 0)
  const max = ns.length ? Math.max(...ns) : 0
  return mitad ? Math.floor(max / 2) : max
}

/** El turno de la iniciativa como clave: el gasto de movimiento vale solo para ese */
const claveTurno = (ini) => `${Number(ini?.ronda) || 1}.${Number(ini?.turno) || 0}`

/**
 * A cuántos pasos queda cada casilla desde `desde`, moviéndose en las ocho
 * direcciones sin pisar donde `paso(col, fila)` diga que no. Para un token
 * grande, (col, fila) es su esquina.
 * Diagonales 5-10-5: la primera cuesta un paso, la segunda dos, y así
 * alternando. `diag` = 1 si la próxima ya cuesta dos (lo que arrastra del
 * turno); en `par` (Uint8Array de cols × filas, opcional) queda cómo llega a
 * cada casilla por su camino más corto.
 * `costo(col, fila)` → por cuánto se multiplica entrar ahí (2 en terreno difícil).
 * @returns Int16Array de cols × filas: pasos, o -1 si no se llega en `max`
 */
const alcance = ({ cols, filas, desde, max, paso, costo = null, diag = 0, par = null }) => {
  const n = cols * filas
  const dist = new Int16Array(Math.max(0, n)).fill(-1)
  if (!(cols > 0) || !(filas > 0)) return dist
  // Estado = casilla × 2 + paridad de diagonales. Un cubo por distancia.
  const d2 = new Int16Array(n * 2).fill(-1)
  const ini = (desde.fila * cols + desde.col) * 2 + (diag ? 1 : 0)
  d2[ini] = 0
  const cubos = [[ini]]
  for (let d = 0; d <= max; d++) {
    for (const s of cubos[d] || []) {
      if (d2[s] !== d) continue   // ya se llegó por un camino más corto
      const i = s >> 1, p = s & 1
      if (dist[i] === -1) { dist[i] = d; if (par) par[i] = p }
      if (d === max) continue
      const c0 = i % cols, f0 = (i - c0) / cols
      for (let df = -1; df <= 1; df++) for (let dc = -1; dc <= 1; dc++) {
        if (!dc && !df) continue
        const c = c0 + dc, f = f0 + df
        if (c < 0 || f < 0 || c >= cols || f >= filas) continue
        if (!paso(c, f)) continue
        const enDiagonal = dc !== 0 && df !== 0
        const nd = d + (enDiagonal && p ? 2 : 1) * (costo ? costo(c, f) : 1)
        if (nd > max) continue
        const t = (f * cols + c) * 2 + (enDiagonal ? 1 - p : p)
        if (d2[t] !== -1 && d2[t] <= nd) continue
        d2[t] = nd
        ;(cubos[nd] ||= []).push(t)
      }
    }
  }
  return dist
}

// Modos de moverse que no pisan el suelo: el terreno difícil no les cuesta
const MODOS_AEREOS = ['flying', 'hover']
// …y los que cruzan el agua sin que les cueste (nadando, o por encima)
const MODOS_AGUA = ['swimming', ...MODOS_AEREOS]
// Terrenos que ve todo el mundo (donde ya está revelado). Las zonas prohibidas, solo el DM
const TERRENOS = ['dificil', 'muro', 'agua', 'peligro', 'cobertura', 'abismo']
const pies = (v) => { const n = typeof v === 'number' ? v : parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10); return Number.isFinite(n) && n > 0 ? n : 0 }

/**
 * Las velocidades de una criatura, de pares [nombre, valor] (los Pokémon traen
 * hasta cuatro; entrenadores y NPC, solo caminar). La más alta de cada modo.
 * @returns [{ modo: 'walking' | 'flying' | …, ft }]
 */
const velocidades = (pares) => {
  const out = []
  for (const [nombre, valor] of pares) {
    const ft = pies(valor)
    if (!ft) continue
    const modo = String(nombre || 'walking').trim().toLowerCase() || 'walking'
    const ya = out.find(v => v.modo === modo)
    if (ya) ya.ft = Math.max(ya.ft, ft); else out.push({ modo, ft })
  }
  return out
}

/**
 * Los pies que puede moverse en el turno con ese modo (sin él, el más rápido):
 * Paralizado va a la mitad, y si corrió, el doble.
 */
const piesDeTurno = (vels, modo, { mitad = false, corrio = false } = {}) => {
  const v = (vels || []).find(x => x.modo === modo) || (vels || []).reduce((a, b) => (b.ft > (a?.ft ?? 0) ? b : a), null)
  const base = v ? (mitad ? Math.floor(v.ft / 2) : v.ft) : 0
  return corrio ? base * 2 : base
}

/** ¿Hay línea de visión entre dos huellas? De centro a centro, sin cruzar ninguna casilla de `muro` (las propias no cuentan) */
const lineaLibre = (muro, cols, a, b) => {
  if (!muro) return true
  const la = a.lado || 1, lb = b.lado || 1
  const ax = a.col + la / 2, ay = a.fila + la / 2, bx = b.col + lb / 2, by = b.fila + lb / 2
  const pasos = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 4))
  const en = (h, l, c, f) => c >= h.col && c < h.col + l && f >= h.fila && f < h.fila + l
  for (let i = 1; i < pasos; i++) {
    const c = Math.floor(ax + ((bx - ax) * i) / pasos), f = Math.floor(ay + ((by - ay) * i) / pasos)
    if (en(a, la, c, f) || en(b, lb, c, f)) continue
    if (enCapa(muro, cols, c, f)) return false
  }
  return true
}

module.exports = {
  velocidadFt, claveTurno, alcance, MODOS_AEREOS, MODOS_AGUA, TERRENOS, velocidades, piesDeTurno, casillasEntre, lineaLibre, sanearFiguras, MAX_FIGURAS,
  CELDA_MIN, LADO_MAX, sanearCalibracion, dimensiones, dentro, distanciaFt, ladoDeTalla, cabe, seSolapan,
  leerCapa, escribirCapa, enCapa, capaEntera, pintarCapa, huellaEnCapa,
}
