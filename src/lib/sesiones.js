// Sesiones de juego a partir del registro de la partida. No hay un "iniciar
// sesión": la mesa se reúne un día entero, más o menos una vez al mes. Así
// que una sesión es un día de calendario (en la hora local de la mesa) con al
// menos MIN_LINEAS líneas en el registro. Los días con menos son pruebas o
// ajustes sueltos y se saltan. Decisión del usuario del 2026-12-06.
//
// La regla se aplica en SQL (services/partida_log.service.js); aquí quedan
// los parámetros y el armado del resumen.

// Lo que deja una sesión real de un día completo pasa de sobra este número
const MIN_LINEAS = 150

// Zona horaria con la que se corta el día. Supabase guarda en UTC, así que sin
// esto una sesión que acaba de noche se partiría en dos días.
const ZONA = process.env.SESIONES_TZ || 'America/Bogota'

// Lo que se lista una por una en el resumen; el resto solo se cuenta.
const TIPOS_DESTACADOS = ['captura', 'evolucion', 'nivel', 'pokemon', 'feat']

/** Conteos por tipo y las líneas destacadas de una sesión (filas en orden). */
const resumir = (sesion) => {
  if (!sesion?.length) return null
  const conteos = {}
  for (const f of sesion) {
    const t = f.tipo || 'otro'
    conteos[t] = (conteos[t] || 0) + 1
  }
  return {
    id_inicio: sesion[0].id,
    desde: sesion[0].time,
    hasta: sesion[sesion.length - 1].time,
    total: sesion.length,
    conteos,
    destacados: sesion.filter(f => TIPOS_DESTACADOS.includes(f.tipo)).map(f => ({ tipo: f.tipo, texto: f.texto, time: f.time })),
  }
}

module.exports = { resumir, MIN_LINEAS, ZONA, TIPOS_DESTACADOS }
