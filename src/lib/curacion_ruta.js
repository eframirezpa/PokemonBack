// Curación que da la ruta del entrenador (Nurse), leída del catálogo cada vez:
//
//   healing_bonus      (nv 2)       → + modificador de WIS, mínimo 1, cada vez
//                                     que cura a un Pokémon con un item o rasgo
//   healing_dice       (nv 5/9/15)  → los dados de la golosina del Pokéchef; vale
//                                     el del nivel más alto alcanzado
//   status_cure_check  (nv 9)       → Field Medic: prueba de Medicine contra una DC
//   status_save_advantage (nv 15)   → Tip-top: ventaja en salvaciones contra estados
//
// Los usos de la golosina son el contador feature_uses de lib/path_usos.js
// (llave 'pokechef_treat'): aquí solo se dice cuánto cura.
const { query, SCHEMA } = require('../config/db')
const { maximoEnProsa } = require('./recurso_formula')
const { usosDeRuta } = require('./path_usos')

const delCatalogo = async (id_personaje, tipo, run = query) => {
  if (id_personaje == null) return []
  const { rows } = await run(
    `SELECT pb.*
       FROM "${SCHEMA}"."personaje" p
       JOIN "${SCHEMA}"."path_bonus" pb ON pb.path_id = p.personaje_path
      WHERE p.id_personaje = $1
        AND lower(pb.path_bonus_type) = $2
        AND pb.path_bonus_level <= COALESCE(p.personaje_level, 0)
      ORDER BY pb.path_bonus_level DESC, pb.path_bonus_id`, [id_personaje, tipo])
  return rows
}

/** '3d10+6' → { n: 3, caras: 10, mod: 6, min: 9, max: 36 }; null si no se entiende */
const parseDados = (txt) => {
  const m = /^\s*(\d+)\s*d\s*(\d+)\s*(?:\+\s*(\d+))?\s*$/i.exec(String(txt || ''))
  if (!m) return null
  const n = Number(m[1]), caras = Number(m[2]), mod = Number(m[3] || 0)
  return { n, caras, mod, min: n + mod, max: n * caras + mod }
}

/** HP extra que suma al curar a un Pokémon (0 si la ruta no da nada) */
const bonoCuracionPokemon = async (id_personaje, run = query) => {
  const [b] = await delCatalogo(id_personaje, 'healing_bonus', run)
  if (!b) return 0
  const v = await maximoEnProsa(b.path_bonus_uses_formula, id_personaje, b.path_bonus_uses_limit, run)
  return Math.max(0, Number(v) || 0)
}

/**
 * Todo lo de curación de la ruta, para el panel de items.
 * @returns { bono_pokemon, golosina: {...}|null, primeros_auxilios: {...}|null }
 */
const curacionDeRuta = async (id_personaje, run = query) => {
  const bono_pokemon = await bonoCuracionPokemon(id_personaje, run)

  let golosina = null
  const [dados] = await delCatalogo(id_personaje, 'healing_dice', run)
  const d = dados ? parseDados(dados.path_bonus_value) : null
  if (d) {
    // El contador de usos es el feature_uses de la misma llave
    const { rows: fu } = await run(
      `SELECT path_bonus_id FROM "${SCHEMA}"."path_bonus"
        WHERE path_id = $1 AND lower(path_bonus_type) = 'feature_uses'
          AND lower(path_bonus_key) = lower($2) LIMIT 1`, [dados.path_id, dados.path_bonus_key])
    const clave = fu[0] ? `ruta-${fu[0].path_bonus_id}` : null
    const usos = clave ? (await usosDeRuta(id_personaje, null, run)).find(u => u.clave === clave) : null
    if (usos) {
      golosina = {
        clave, nombre: `Golosina de ${usos.nombre}`, rasgo: usos.nombre,
        actual: usos.actual, maximo: usos.maximo,
        dados: { n: d.n, caras: d.caras, mod: d.mod }, min: d.min, max: d.max,
      }
    }
  }

  let primeros_auxilios = null
  const [fm] = await delCatalogo(id_personaje, 'status_cure_check', run)
  if (fm) {
    primeros_auxilios = {
      nombre: fm.path_bonus_feature_name,
      skill: 'Medicine',
      dc: Number.parseInt(fm.path_bonus_value, 10) || 12,
    }
  }
  return { bono_pokemon, golosina, primeros_auxilios }
}

/** ¿Sus Pokémon tiran con ventaja para no recibir estados? (Tip-top) */
const ventajaContraEstados = async (id_personaje, run = query) =>
  (await delCatalogo(id_personaje, 'status_save_advantage', run)).length > 0

module.exports = { parseDados, bonoCuracionPokemon, curacionDeRuta, ventajaContraEstados }
