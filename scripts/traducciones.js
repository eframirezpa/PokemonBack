// Traducciones del catálogo por lotes (plan de idiomas, etapa 6).
//
//   node scripts/traducciones.js exportar feats paths …
//       → traducciones/<tabla>.csv con lo que hay en la BD: tabla, registro_id,
//         nombre, campo, en (original), es (traducción actual), revisado.
//         Así se revisa en una hoja de cálculo: se corrige `es` y se pone
//         revisado = si.
//   node scripts/traducciones.js importar traducciones/feats.csv
//       → guarda la columna `es` en juego.traduccion. Una fila ya revisada en
//         la BD solo se pisa si el CSV también la trae revisada.
//   node scripts/traducciones.js sql traducciones/feats.csv
//       → traducciones/<tabla>_PRODUCCION.sql para Supabase. Va por NOMBRE
//         (feat_name…) y no por id, para no depender de que los ids coincidan.
//
// El glosario de términos fijos está en traducciones/GLOSARIO.md.
require('dotenv').config({ quiet: true })
const fs = require('fs')
const path = require('path')
const { query, SCHEMA } = require('../src/config/db')
const { CAMPOS } = require('../src/lib/traduccion')

const DIR = path.join(__dirname, '..', 'traducciones')
// Columna de nombre de cada tabla (la clave natural para producción)
const NOMBRE = {
  feats: 'feat_name', paths: 'path_name', backgrounds: 'background_name', origins: 'origin_name',
  abilities: 'ability_name', moves: 'move_name', items: 'item_name', pokemon: 'pokemon_name',
  natures: 'nature_name', specializations: 'specialization_name', weapon_types: 'weapon_type_name',
  armor_types: 'armor_type_name', weapon_properties: 'weapon_property_name', bonds: 'bond_name',
}
const COLUMNAS = ['tabla', 'registro_id', 'nombre', 'campo', 'en', 'es', 'revisado', 'origen']

// ── CSV (RFC 4180: comillas dobles, saltos de línea dentro de comillas) ──
const celda = (v) => {
  const s = v == null ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const leerCsv = (texto) => {
  const filas = []
  let fila = [], campo = '', comillas = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++ }
      else if (c === '"') comillas = false
      else campo += c
    } else if (c === '"') comillas = true
    else if (c === ',') { fila.push(campo); campo = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++
      fila.push(campo); filas.push(fila); fila = []; campo = ''
    } else campo += c
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila) }
  const [cab, ...resto] = filas.filter(f => f.some(x => x !== ''))
  return resto.map(f => Object.fromEntries(cab.map((k, i) => [k.replace(/^﻿/, ''), f[i] ?? ''])))
}
// Columna opcional `origen` (ia | pokeapi); revisado siempre es manual
const origenDe = (f) => esSi(f.revisado) ? 'manual' : (f.origen === 'pokeapi' ? 'pokeapi' : 'ia')
const esSi = (v) => /^(si|sí|true|1|x)$/i.test(String(v || '').trim())

const exportar = async (tablas) => {
  fs.mkdirSync(DIR, { recursive: true })
  for (const tabla of tablas) {
    const def = CAMPOS[tabla]
    if (!def) throw new Error(`Tabla sin campos traducibles: ${tabla}`)
    const { rows } = await query(`SELECT * FROM "${SCHEMA}"."${tabla}" ORDER BY ${def.id}`)
    const { rows: tr } = await query(
      `SELECT registro_id, campo, texto, revisado, origen FROM "${SCHEMA}".traduccion WHERE tabla = $1 AND idioma = 'es'`, [tabla])
    const actual = new Map(tr.map(t => [`${t.registro_id}|${t.campo}`, t]))
    const lineas = [COLUMNAS.join(',')]
    for (const r of rows) {
      for (const campo of def.campos) {
        const en = r[campo]
        if (en == null || !String(en).trim()) continue
        const t = actual.get(`${r[def.id]}|${campo}`)
        lineas.push([tabla, r[def.id], r[NOMBRE[tabla]], campo, en, t?.texto ?? '', t?.revisado ? 'si' : '', t?.origen === 'pokeapi' ? 'pokeapi' : ''].map(celda).join(','))
      }
    }
    const f = path.join(DIR, `${tabla}.csv`)
    fs.writeFileSync(f, '﻿' + lineas.join('\n') + '\n')   // BOM: Excel lo abre en UTF-8
    console.log(`${f}: ${lineas.length - 1} textos`)
  }
}

const filasDeCsv = (archivo) => leerCsv(fs.readFileSync(archivo, 'utf8'))
  .filter(f => f.es && f.es.trim() && CAMPOS[f.tabla]?.campos.includes(f.campo))

const importar = async (archivo) => {
  const filas = filasDeCsv(archivo)
  let n = 0
  for (const f of filas) {
    const revisado = esSi(f.revisado)
    const { rowCount } = await query(
      `INSERT INTO "${SCHEMA}".traduccion (tabla, registro_id, campo, idioma, texto, origen, revisado)
       VALUES ($1, $2, $3, 'es', $4, $5, $6)
       ON CONFLICT (tabla, registro_id, campo, idioma) DO UPDATE
         SET texto = EXCLUDED.texto, revisado = EXCLUDED.revisado, origen = EXCLUDED.origen, updated_at = now()
         WHERE NOT "${SCHEMA}".traduccion.revisado OR EXCLUDED.revisado`,
      [f.tabla, Number(f.registro_id), f.campo, f.es.trim(), origenDe(f), revisado])
    n += rowCount
  }
  console.log(`${archivo}: ${n} de ${filas.length} guardadas`)
}

const sql = (archivo) => {
  const filas = filasDeCsv(archivo)
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`
  const porTabla = {}
  for (const f of filas) (porTabla[f.tabla] ||= []).push(f)
  let out = `-- Traducciones al español generadas desde ${path.basename(archivo)} (plan de idiomas,
-- etapa 6). Van por nombre, no por id. Una traducción ya revisada en la BD
-- solo se pisa con otra revisada. Se puede correr más de una vez. Necesita la
-- migración 0021 (traduccion_PRODUCCION.sql).

BEGIN;
`
  for (const [tabla, fs_] of Object.entries(porTabla)) {
    const def = CAMPOS[tabla]
    const valores = fs_.map(f => `  (${q(f.nombre)}, ${q(f.campo)}, ${q(f.es.trim())}, ${q(origenDe(f))}, ${esSi(f.revisado)})`).join(',\n')
    out += `
INSERT INTO "juego"."traduccion" (tabla, registro_id, campo, idioma, texto, origen, revisado)
SELECT '${tabla}', t.${def.id}, v.campo, 'es', v.texto, v.origen, v.revisado
  FROM (VALUES
${valores}
  ) AS v(nombre, campo, texto, origen, revisado)
  JOIN "juego"."${tabla}" t ON t.${NOMBRE[tabla]} = v.nombre
ON CONFLICT (tabla, registro_id, campo, idioma) DO UPDATE
  SET texto = EXCLUDED.texto, revisado = EXCLUDED.revisado, origen = EXCLUDED.origen, updated_at = now()
  WHERE NOT "juego"."traduccion".revisado OR EXCLUDED.revisado;
`
  }
  out += '\nCOMMIT;\n'
  const destino = archivo.replace(/\.csv$/, '_PRODUCCION.sql')
  fs.writeFileSync(destino, out)
  console.log(`${destino}: ${filas.length} textos`)
}

const [orden, ...args] = process.argv.slice(2)
const acciones = { exportar: () => exportar(args), importar: () => importar(args[0]), sql: () => sql(args[0]) }
if (!acciones[orden]) {
  console.log('Uso: node scripts/traducciones.js exportar <tabla…> | importar <csv> | sql <csv>')
  process.exit(1)
}
Promise.resolve(acciones[orden]()).then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1) })
