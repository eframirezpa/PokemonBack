// Usos por descanso que da la ruta del entrenador (path_bonus_type =
// 'feature_uses'): Cheerleader, Gotta Catch 'Em All, Pokéchef, Spirit… y,
// por Pokémon, Show Me What You've Got.
//
// Como los bonos de ataque (lib/path_attack.js), se leen del CATÁLOGO cada vez,
// filtrando por la ruta y el nivel del personaje: así los que ya pasaron ese
// nivel los tienen sin migrar nada, y el máximo sigue a la proficiencia o a la
// característica de la que sale.
//
// Lo único que se guarda es lo GASTADO, en personaje_path_bonus:
//
//   type   'feature_uses'
//   llave  path_bonus_id del catálogo (texto)
//   target usos que quedan
//   value  cuándo vuelven: 'short rest' o 'long rest'
//   pokemon_id  el Pokémon, si el uso es de cada Pokémon
//
// Sin fila, el contador está lleno. Descansar es borrar las filas que vuelven
// con ese descanso.
//
// La fila con llave 'pokemon_tracker' (Expert Tracker) no es un contador nuevo:
// sube el tope del Pokemon Tracker, y eso lo lee lib/features_nivel.js.
const { query, SCHEMA } = require('../config/db')
const { maximoEnProsa } = require('./recurso_formula')

const TPPB = `"${SCHEMA}"."personaje_path_bonus"`
const PREFIJO = 'ruta-'
const LLAVES_QUE_NO_SON_CONTADOR = ['pokemon_tracker']

/** 'long rest' | 'short rest' a partir del texto del catálogo */
const recuperacionDe = (txt) => (/short/i.test(String(txt || '')) ? 'short rest' : 'long rest')

/** Rasgos con usos que la ruta del personaje ya le dio */
const usosDelCatalogo = async (id_personaje, destino, run = query) => {
  const targets = destino === 'pokemon' ? ['pokemon', 'all_pokemon'] : ['trainer']
  const { rows } = await run(
    `SELECT pb.*, p.personaje_level, pa.path_level_2_description, pa.path_level_5_description,
            pa.path_level_9_description, pa.path_level_15_description
       FROM "${SCHEMA}"."personaje" p
       JOIN "${SCHEMA}"."path_bonus" pb ON pb.path_id = p.personaje_path
       JOIN "${SCHEMA}"."paths" pa ON pa.path_id = p.personaje_path
      WHERE p.id_personaje = $1
        AND lower(pb.path_bonus_type) = 'feature_uses'
        AND lower(pb.path_bonus_target) = ANY($2)
        AND NOT (lower(COALESCE(pb.path_bonus_key, '')) = ANY($3))
        AND pb.path_bonus_level <= COALESCE(p.personaje_level, 0)
      ORDER BY pb.path_bonus_level, pb.path_bonus_id`,
    [id_personaje, targets, LLAVES_QUE_NO_SON_CONTADOR])
  return rows
}

/** Tope de usos: un número fijo, o una fórmula en prosa ("proficiency modifier") */
const maximoDe = async (b, id_personaje, run = query) => {
  const fijo = parseInt(b.path_bonus_uses_value, 10)
  if (Number.isFinite(fijo)) return Math.max(0, fijo)
  const m = await maximoEnProsa(b.path_bonus_uses_formula, id_personaje, b.path_bonus_uses_limit, run)
  return m == null ? 1 : m   // fórmula que no se entiende: al menos el uso del rasgo
}

const gastados = async (id_personaje, id_personaje_pokemon, run = query) => {
  const { rows } = await run(
    `SELECT personaje_path_bonus_id AS id, personaje_path_bonus_llave AS llave,
            personaje_path_bonus_target AS actual
       FROM ${TPPB}
      WHERE personaje_path_bonus_personaje_id = $1
        AND lower(personaje_path_bonus_type) = 'feature_uses'
        AND personaje_path_bonus_pokemon_id IS NOT DISTINCT FROM $2`,
    [id_personaje, id_personaje_pokemon ?? null])
  return new Map(rows.map(r => [String(r.llave), r]))
}

/**
 * Los contadores, con la forma de los recursos del panel (tipo 'feature', como
 * el Pokemon Tracker: así se gastan por /feature/:clave sin tocar el front).
 *
 * @param id_personaje_pokemon  null → los del entrenador; un id → los de ese Pokémon
 */
const usosDeRuta = async (id_personaje, id_personaje_pokemon = null, run = query) => {
  const destino = id_personaje_pokemon == null ? 'trainer' : 'pokemon'
  const cat = await usosDelCatalogo(id_personaje, destino, run)
  if (!cat.length) return []
  const usados = await gastados(id_personaje, id_personaje_pokemon, run)
  const out = []
  for (const b of cat) {
    const maximo = await maximoDe(b, id_personaje, run)
    const fila = usados.get(String(b.path_bonus_id))
    const actual = fila ? Math.min(maximo, Math.max(0, Number(fila.actual) || 0)) : maximo
    const recuperacion = recuperacionDe(b.path_bonus_uses_recovery)
    out.push({
      id: `${PREFIJO}${b.path_bonus_id}${id_personaje_pokemon != null ? `-${id_personaje_pokemon}` : ''}`,
      clave: `${PREFIJO}${b.path_bonus_id}`,
      nombre: b.path_bonus_feature_name,
      actual, maximo,
      tipo: 'feature',
      recuperacion,
      feat: {
        feat_name: b.path_bonus_feature_name,
        feat_benefits: b[`path_level_${b.path_bonus_level}_description`] || b.path_bonus_notes || '',
      },
    })
  }
  return out
}

const esClaveDeRuta = (clave) => String(clave || '').startsWith(PREFIJO)

// El rasgo del catálogo detrás de una clave, solo si el personaje lo tiene
const rasgo = async (id_personaje, clave, id_personaje_pokemon, run = query) => {
  const id = Number(String(clave).slice(PREFIJO.length))
  if (!Number.isInteger(id)) return null
  const cat = await usosDelCatalogo(id_personaje, id_personaje_pokemon == null ? 'trainer' : 'pokemon', run)
  return cat.find(b => Number(b.path_bonus_id) === id) || null
}

const guardar = async (id_personaje, b, actual, id_personaje_pokemon, run = query) => {
  await run(
    `DELETE FROM ${TPPB}
      WHERE personaje_path_bonus_personaje_id = $1
        AND lower(personaje_path_bonus_type) = 'feature_uses'
        AND personaje_path_bonus_llave = $2
        AND personaje_path_bonus_pokemon_id IS NOT DISTINCT FROM $3`,
    [id_personaje, String(b.path_bonus_id), id_personaje_pokemon ?? null])
  await run(
    `INSERT INTO ${TPPB} (
       personaje_path_bonus_personaje_id, personaje_path_bonus_type,
       personaje_path_bonus_llave, personaje_path_bonus_value,
       personaje_path_bonus_target, personaje_path_bonus_level,
       personaje_path_bonus_pokemon_id
     ) VALUES ($1, 'feature_uses', $2, $3, $4, $5, $6)`,
    [id_personaje, String(b.path_bonus_id), recuperacionDe(b.path_bonus_uses_recovery),
     String(actual), b.path_bonus_level, id_personaje_pokemon ?? null])
}

/** Gasta un uso. { actual, maximo } o { error } */
const gastarUsoDeRuta = async (id_personaje, clave, id_personaje_pokemon = null, run = query) => {
  const b = await rasgo(id_personaje, clave, id_personaje_pokemon, run)
  if (!b) return { error: 'notfound' }
  const maximo = await maximoDe(b, id_personaje, run)
  const usados = await gastados(id_personaje, id_personaje_pokemon, run)
  const fila = usados.get(String(b.path_bonus_id))
  const actual = fila ? Math.min(maximo, Number(fila.actual) || 0) : maximo
  if (actual < 1) return { error: 'insufficient', actual: 0 }
  await guardar(id_personaje, b, actual - 1, id_personaje_pokemon, run)
  return { actual: actual - 1, maximo }
}

/** Fija los usos (el lápiz), entre 0 y el tope */
const fijarUsoDeRuta = async (id_personaje, clave, valor, id_personaje_pokemon = null, run = query) => {
  const b = await rasgo(id_personaje, clave, id_personaje_pokemon, run)
  if (!b) return { error: 'notfound' }
  const maximo = await maximoDe(b, id_personaje, run)
  const actual = Math.min(maximo, Math.max(0, Math.floor(Number(valor) || 0)))
  await guardar(id_personaje, b, actual, id_personaje_pokemon, run)
  return { actual, maximo }
}

/**
 * Repone con un descanso: borra lo gastado que vuelve con él. El largo
 * repone también lo del corto.
 *
 * @param pokemons  ids de los Pokémon que descansan (los del entrenador van aparte)
 */
const reponerUsosDeRuta = async (run, id_personaje, { descanso = 'long rest', entrenador = true, pokemons = [] } = {}) => {
  const valores = descanso === 'short rest' ? ['short rest'] : ['short rest', 'long rest']
  let n = 0
  if (entrenador) {
    const r = await run(
      `DELETE FROM ${TPPB}
        WHERE personaje_path_bonus_personaje_id = $1
          AND lower(personaje_path_bonus_type) = 'feature_uses'
          AND personaje_path_bonus_pokemon_id IS NULL
          AND lower(personaje_path_bonus_value) = ANY($2)`, [id_personaje, valores])
    n += r.rowCount || 0
  }
  if (pokemons.length) {
    const r = await run(
      `DELETE FROM ${TPPB}
        WHERE personaje_path_bonus_personaje_id = $1
          AND lower(personaje_path_bonus_type) = 'feature_uses'
          AND personaje_path_bonus_pokemon_id = ANY($2::int[])
          AND lower(personaje_path_bonus_value) = ANY($3)`, [id_personaje, pokemons, valores])
    n += r.rowCount || 0
  }
  return n
}

/** Tope del Pokemon Tracker si la ruta lo sube (Expert Tracker); null si no */
const topeTrackerDeRuta = async (id_personaje, run = query) => {
  const { rows } = await run(
    `SELECT MAX(NULLIF(regexp_replace(pb.path_bonus_uses_value, '[^0-9]', '', 'g'), '')::int) AS tope
       FROM "${SCHEMA}"."personaje" p
       JOIN "${SCHEMA}"."path_bonus" pb ON pb.path_id = p.personaje_path
      WHERE p.id_personaje = $1
        AND lower(pb.path_bonus_type) = 'feature_uses'
        AND lower(pb.path_bonus_key) = 'pokemon_tracker'
        AND pb.path_bonus_level <= COALESCE(p.personaje_level, 0)`, [id_personaje])
  return rows[0]?.tope != null ? Number(rows[0].tope) : null
}

module.exports = {
  PREFIJO, recuperacionDe, esClaveDeRuta,
  usosDeRuta, gastarUsoDeRuta, fijarUsoDeRuta, reponerUsosDeRuta, topeTrackerDeRuta,
}
