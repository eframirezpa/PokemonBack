// Rasgos de Type Master que dependen de las especializaciones del entrenador y
// de los tipos de cada Pokémon (lib/especializacion.js decide la coincidencia):
//
//   nv 5  Drawing    → +2 al ataque. Es un attack_bonus con target
//                      'specialized_type_pokemon': lo suma lib/path_attack.js.
//   nv 9  Storing    → resistencia a UNO de los tipos de sus especializaciones,
//                      elegido una vez y para siempre ("This type may never
//                      change"). Se guarda en personaje_path_bonus con tipo
//                      'type_resistance' y el tipo en la llave.
//   nv 15 Releasing  → el STAB se suma a cualquier movimiento de daño, aunque
//                      no sea de su tipo (path_bonus_type 'stab_any_move').
//
// Como los demás bonos de ruta que dependen del nivel, el catálogo se lee cada
// vez: quien ya pasó el nivel lo tiene sin migrar nada.
const { query, SCHEMA } = require('../config/db')
const { coincidenciasPorPokemon } = require('./especializacion')

const TPPB = `"${SCHEMA}"."personaje_path_bonus"`

// Filas del catálogo de un tipo que la ruta del personaje ya le dio
const delCatalogo = async (id_personaje, tipo, run = query) => {
  const { rows } = await run(
    `SELECT pb.path_bonus_id, pb.path_bonus_level, pb.path_bonus_feature_name
       FROM "${SCHEMA}"."personaje" p
       JOIN "${SCHEMA}"."path_bonus" pb ON pb.path_id = p.personaje_path
      WHERE p.id_personaje = $1
        AND lower(pb.path_bonus_type) = $2
        AND pb.path_bonus_level <= COALESCE(p.personaje_level, 0)
      ORDER BY pb.path_bonus_level, pb.path_bonus_id`, [id_personaje, tipo])
  return rows
}

// Tipos de las especializaciones del entrenador ('Fire', 'Water'…)
const tiposEspecializados = async (id_personaje, run = query) => {
  const { rows } = await run(
    // El nombre canónico sale de pokemon_types ('Poison'): en specializations
    // viene en minúsculas, y así coincide con la tabla de efectividad.
    `SELECT DISTINCT COALESCE(pt.pokemon_types_name, s.specialization_pokemon_type_name) AS tipo
       FROM "${SCHEMA}"."personaje_specializations_bonus" b
       JOIN "${SCHEMA}"."specializations" s ON s.specialization_id = b.id_specializations
       LEFT JOIN "${SCHEMA}"."pokemon_types" pt
              ON lower(pt.pokemon_types_name) = lower(s.specialization_pokemon_type_name)
      WHERE b.id_personaje = $1 AND s.specialization_pokemon_type_name IS NOT NULL
      ORDER BY 1`, [id_personaje])
  return rows.map(r => r.tipo).filter(Boolean)
}

const elegidoDe = async (id_personaje, run = query) => {
  const { rows } = await run(
    `SELECT personaje_path_bonus_llave AS tipo FROM ${TPPB}
      WHERE personaje_path_bonus_personaje_id = $1
        AND lower(personaje_path_bonus_type) = 'type_resistance'
      ORDER BY personaje_path_bonus_id LIMIT 1`, [id_personaje])
  return rows[0]?.tipo ?? null
}

/**
 * Elecciones de la ruta que el jugador todavía puede o ya pudo hacer
 * (hoy solo Storing). [{ bonus_id, nombre, nivel, opciones, elegido }]
 */
const eleccionesDeRuta = async (id_personaje, run = query) => {
  const cat = await delCatalogo(id_personaje, 'type_resistance', run)
  if (!cat.length) return []
  const opciones = await tiposEspecializados(id_personaje, run)
  const elegido = await elegidoDe(id_personaje, run)
  return cat.slice(0, 1).map(b => ({
    bonus_id: Number(b.path_bonus_id),
    nombre: b.path_bonus_feature_name,
    nivel: Number(b.path_bonus_level),
    tipo: 'type_resistance',
    opciones, elegido,
  }))
}

/** Guarda la elección. No se puede cambiar una vez hecha. */
const elegirDeRuta = async (id_personaje, bonus_id, valor, run = query) => {
  const e = (await eleccionesDeRuta(id_personaje, run)).find(x => x.bonus_id === Number(bonus_id))
  if (!e) return { error: 'notfound' }
  if (e.elegido) return { error: 'ya', elegido: e.elegido }
  const tipo = e.opciones.find(o => o.toLowerCase() === String(valor || '').trim().toLowerCase())
  if (!tipo) return { error: 'opcion', opciones: e.opciones }
  await run(
    `INSERT INTO ${TPPB} (
       personaje_path_bonus_personaje_id, personaje_path_bonus_type,
       personaje_path_bonus_llave, personaje_path_bonus_value,
       personaje_path_bonus_target, personaje_path_bonus_level
     ) VALUES ($1, 'type_resistance', $2, 'resistance', 'specialized_type_pokemon', $3)`,
    [id_personaje, tipo, e.nivel])
  return { ok: true, elegido: tipo }
}

/** ¿Este Pokémon es de alguno de los tipos especializados del entrenador? */
const esEspecializado = async (id_personaje, id_personaje_pokemon, run = query) => {
  if (id_personaje == null || id_personaje_pokemon == null) return false
  const m = await coincidenciasPorPokemon(id_personaje, run)
  return (m.get(Number(id_personaje_pokemon)) || 0) > 0
}

/**
 * Lo que Type Master le da a un Pokémon concreto.
 * @returns { especializado, resistencia: 'Fire'|null, stab_todo_movimiento: bool }
 */
const efectosTypeMaster = async (id_personaje, id_personaje_pokemon, run = query) => {
  const nada = { especializado: false, resistencia: null, stab_todo_movimiento: false }
  if (!await esEspecializado(id_personaje, id_personaje_pokemon, run)) return nada
  const releasing = await delCatalogo(id_personaje, 'stab_any_move', run)
  const storing = await delCatalogo(id_personaje, 'type_resistance', run)
  return {
    especializado: true,
    resistencia: storing.length ? await elegidoDe(id_personaje, run) : null,
    stab_todo_movimiento: releasing.length > 0,
  }
}

module.exports = { eleccionesDeRuta, elegirDeRuta, esEspecializado, efectosTypeMaster }
