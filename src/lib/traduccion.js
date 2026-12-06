// Traducciones del catálogo (plan de idiomas, etapa 4).
//
// El catálogo está en inglés en la BD y así lo sigue leyendo la lógica
// (estadoMovimiento, npcAcciones, item_curacion, move_type = 'Fire'…). Las
// traducciones viven en juego.traduccion y la API solo las AGREGA:
//
//   { feat_id: 3, feat_benefits: 'You gain…', tr: { feat_benefits: 'Ganas…' } }
//
// El front muestra txt(fila, 'feat_benefits') = tr.feat_benefits ?? original.
// Lo que no esté traducido sale en inglés.
//
// Nombres de Pokémon, movimientos y habilidades NO se traducen (decisión del
// 2026-12-03); tampoco los de feats y paths, que las reglas y los textos citan
// en inglés. Sí los de items y naturalezas, y por eso solo esos dos buscan por
// nombre en ambos idiomas.
const { query, SCHEMA } = require('../config/db')
const { POR_DEFECTO } = require('./idioma')

const TT = `"${SCHEMA}"."traduccion"`

// tabla → columna id y campos que se pueden traducir
const CAMPOS = {
  feats:             { id: 'feat_id', campos: ['feat_prerequisite', 'feat_benefits', 'feat_notes'] },
  paths:             { id: 'path_id', campos: ['path_level_2_description', 'path_level_5_description', 'path_level_9_description', 'path_level_15_description', 'path_full_description'] },
  backgrounds:       { id: 'background_id', campos: ['background_description', 'background_ability_scores_description', 'background_skill_proficiencies_description', 'background_tool_proficiencies_description', 'background_armor_proficiencies_description', 'background_weapon_proficiencies_description', 'background_feat_description'] },
  origins:           { id: 'origin_id', campos: ['origin_description', 'origin_ability_scores_description', 'origin_skill_proficiencies_description'] },
  abilities:         { id: 'ability_id', campos: ['ability_description'] },
  moves:             { id: 'move_id', campos: ['move_description', 'move_higher_levels', 'move_optional_rules'] },
  items:             { id: 'item_id', campos: ['item_name', 'item_description'], nombre: 'item_name' },
  pokemon:           { id: 'pokemon_id', campos: ['pokemon_description', 'pokemon_special_ability_text'] },
  natures:           { id: 'nature_id', campos: ['nature_name'], nombre: 'nature_name' },
  specializations:   { id: 'specialization_id', campos: ['specialization_description'] },
  weapon_types:      { id: 'weapon_type_id', campos: ['weapon_type_description'] },
  armor_types:       { id: 'armor_type_id', campos: ['armor_type_description'] },
  weapon_properties: { id: 'weapon_property_id', campos: ['weapon_property_description'] },
  bonds:             { id: 'bond_id', campos: ['bond_description', 'bond_mechanical_effect', 'bond_command_failure_effect'] },
}

// El original está en inglés: en inglés no hay nada que agregar
const IDIOMA_ORIGINAL = 'en'

// Tope de objetos que se revisan en una respuesta, por si alguna es enorme
const MAX_NODOS = 50000

/**
 * Las filas traducibles que hay en una respuesta, a cualquier profundidad:
 * un objeto es fila de una tabla si trae su id y alguno de sus campos
 * traducibles (así sirven también los items de la mochila o las habilidades
 * dentro de un Pokémon). → Map(tabla → [filas])
 */
const filasTraducibles = (cuerpo) => {
  const porTabla = new Map()
  const pila = [cuerpo]
  let vistos = 0
  while (pila.length && vistos < MAX_NODOS) {
    const n = pila.pop()
    if (!n || typeof n !== 'object') continue
    vistos++
    if (Array.isArray(n)) { for (const x of n) if (x && typeof x === 'object') pila.push(x); continue }
    for (const [tabla, def] of Object.entries(CAMPOS)) {
      if (n[def.id] != null && def.campos.some(c => typeof n[c] === 'string')) {
        if (!porTabla.has(tabla)) porTabla.set(tabla, [])
        porTabla.get(tabla).push(n)
      }
    }
    for (const v of Object.values(n)) if (v && typeof v === 'object') pila.push(v)
  }
  return porTabla
}

/** Agrega `tr` a las filas traducibles del cuerpo, en ese idioma. Devuelve el mismo cuerpo. */
const agregarTraducciones = async (cuerpo, idioma = POR_DEFECTO) => {
  if (idioma === IDIOMA_ORIGINAL) return cuerpo
  const porTabla = filasTraducibles(cuerpo)
  await Promise.all([...porTabla].map(async ([tabla, filas]) => {
    const def = CAMPOS[tabla]
    const ids = [...new Set(filas.map(f => Number(f[def.id])).filter(Number.isInteger))]
    if (!ids.length) return
    const { rows } = await query(
      `SELECT registro_id, campo, texto FROM ${TT}
        WHERE tabla = $1 AND idioma = $2 AND registro_id = ANY($3::int[]) AND campo = ANY($4::text[])`,
      [tabla, idioma, ids, def.campos])
    if (!rows.length) return
    const porId = new Map()
    for (const r of rows) {
      if (!porId.has(r.registro_id)) porId.set(r.registro_id, {})
      porId.get(r.registro_id)[r.campo] = r.texto
    }
    for (const f of filas) {
      const tr = porId.get(Number(f[def.id]))
      // Solo los campos que la fila trae: un id suelto no gana textos de más
      if (tr) for (const [campo, texto] of Object.entries(tr)) if (campo in f) (f.tr ||= {})[campo] = texto
    }
  }))
  return cuerpo
}

/**
 * Middleware general: toda respuesta JSON de un GET sale con las traducciones
 * del catálogo que contenga, en el idioma de la petición.
 */
const conTraducciones = (req, res, next) => {
  if (req.method !== 'GET' || req.idioma === IDIOMA_ORIGINAL) return next()
  const json = res.json.bind(res)
  res.json = (cuerpo) => {
    if (res.statusCode >= 400 || !cuerpo || typeof cuerpo !== 'object') return json(cuerpo)
    agregarTraducciones(cuerpo, req.idioma)
      .then(json)
      .catch((e) => { console.error('Traducciones:', e.message); json(cuerpo) })
    return res
  }
  next()
}

/**
 * Condición SQL para buscar por nombre en el original y en sus traducciones.
 * `ref` es el parámetro ya puesto ('$1') con el patrón ILIKE; `alias` es el de
 * la tabla en la consulta, si tiene.
 */
const condicionBusqueda = (tabla, ref, alias = '') => {
  const def = CAMPOS[tabla]
  const p = alias ? `${alias}.` : ''
  if (!def?.nombre) throw new Error(`${tabla} no busca por nombre traducido`)
  return `(${p}${def.nombre} ILIKE ${ref} OR EXISTS (SELECT 1 FROM ${TT} tr_b
    WHERE tr_b.tabla = '${tabla}' AND tr_b.campo = '${def.nombre}' AND tr_b.registro_id = ${p}${def.id} AND tr_b.texto ILIKE ${ref}))`
}

module.exports = { CAMPOS, agregarTraducciones, conTraducciones, condicionBusqueda, filasTraducibles }
