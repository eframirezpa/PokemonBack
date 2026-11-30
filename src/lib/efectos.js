// Efectos con duración (recordatorios de mesa) y casillas de acción. Reglas
// puras, sin base de datos.

const RONDAS_POR_MINUTO = 10
const MAX_RONDAS = 600   // una hora

/**
 * Rondas que dura un texto de duración de poke5e ("1 minute", "Concentration,
 * up to 1 minute", "3 rounds", "1 hour"). null si no es un efecto con duración
 * (instantáneo, o un texto que no se entiende).
 */
const rondasDeDuracion = (texto) => {
  const t = String(texto || '').toLowerCase()
  if (!t || /instant/.test(t)) return null
  const n = (re) => { const m = t.match(re); return m ? Number(m[1]) : null }
  const rondas = n(/(\d+)\s*round/)
  if (rondas) return Math.min(MAX_RONDAS, rondas)
  const minutos = n(/(\d+)\s*min/)
  if (minutos) return Math.min(MAX_RONDAS, minutos * RONDAS_POR_MINUTO)
  const horas = n(/(\d+)\s*hour/)
  if (horas) return MAX_RONDAS
  if (/\bround\b/.test(t)) return 1
  if (/\bminute\b/.test(t)) return RONDAS_POR_MINUTO
  return null
}

/** Cuándo caduca un efecto lanzado ahora: { ronda_fin, turno_origen } o nulos sin combate. */
const caducidad = (iniciativa, rondas) => {
  const r = Number(rondas)
  if (!iniciativa || iniciativa.estado !== 'activa' || !Number.isFinite(r) || r <= 0) {
    return { ronda_fin: null, turno_origen: null }
  }
  return { ronda_fin: (Number(iniciativa.ronda) || 1) + Math.floor(r), turno_origen: Number(iniciativa.turno) || 0 }
}

/** ¿Ya caducó en esta ronda y turno? */
const caducado = (efecto, ronda, turno) => {
  if (efecto.ronda_fin == null) return false
  const fin = Number(efecto.ronda_fin)
  if (ronda > fin) return true
  return ronda === fin && turno >= (Number(efecto.turno_origen) || 0)
}

/** Rondas que le quedan (null = sin cuenta atrás). */
const rondasRestantes = (efecto, ronda) => (efecto.ronda_fin == null ? null : Math.max(0, Number(efecto.ronda_fin) - ronda))

// ── Casillas de acción ──────────────────────────────────────────────────────
const CASILLAS = ['accion', 'adicional', 'reaccion', 'movimiento']
const casillasVacias = () => ({ accion: false, adicional: false, reaccion: false, movimiento: false })

/** Solo las casillas conocidas, como booleanos. */
const sanearCasillas = (patch) => {
  const out = {}
  for (const c of CASILLAS) if (patch && patch[c] !== undefined) out[c] = !!patch[c]
  return out
}

/** Las acciones de la ronda tras empezar el turno de `clave`: las suyas, vacías. */
const accionesAlEmpezarTurno = (acciones, clave) => ({ ...(acciones || {}), [clave]: casillasVacias() })

module.exports = {
  RONDAS_POR_MINUTO, rondasDeDuracion, caducidad, caducado, rondasRestantes,
  CASILLAS, casillasVacias, sanearCasillas, accionesAlEmpezarTurno,
}
