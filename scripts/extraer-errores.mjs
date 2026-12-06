// Lista los mensajes en español del back (literales y plantillas) para armar
// el catálogo de errores traducidos (src/lib/errores_catalogo.json).
// Uso: node scripts/extraer-errores.mjs > /tmp/mensajes.tsv
// Necesita espree (está en front/node_modules).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../../front/package.json', import.meta.url))
const espree = require('espree')

const raiz = new URL('../src/', import.meta.url).pathname
const EXCLUIR = /lib\/correo\.js$|config\//
const ESPANOL = /[áéíóúñÁÉÍÓÚÑ¿¡]|\b(de|la|el|los|las|un|una|no|se|en|con|por|para|que|del|al|sin|su|sus|es|ya|hay|este|esta|tu|tus|ni|más|puede|debe|debes|solo|y|o|a|falta|requerido|requeridos|incorrectas|intentos)\b/i
const SQL = /\b(SELECT|INSERT|UPDATE|DELETE|FROM|WHERE|JOIN)\b/
const archivos = (d) => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? archivos(p) : p.endsWith('.js') ? [p] : [] })
const vistos = new Map()
const recorrer = (n, f, padre) => { if (!n || typeof n.type !== 'string') return; n.parent = padre; f(n); for (const [k, v] of Object.entries(n)) { if (k === 'parent') continue; if (Array.isArray(v)) v.forEach(x => recorrer(x, f, n)); else if (v && typeof v.type === 'string') recorrer(v, f, n) } }
for (const f of archivos(raiz)) {
  const rel = relative(raiz, f)
  if (EXCLUIR.test(rel)) continue
  const src = readFileSync(f, 'utf8')
  const ast = espree.parse(src, { ecmaVersion: 'latest', sourceType: 'script', range: true })
  recorrer(ast, (n) => {
    let texto = null
    if (n.type === 'Literal' && typeof n.value === 'string') texto = n.value
    else if (n.type === 'TemplateLiteral' && n.parent?.type !== 'TaggedTemplateExpression') {
      texto = n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? `{{${src.slice(...n.expressions[i].range).replace(/\W+/g, '_').replace(/^_|_$/g, '') || 'v'}}}` : '')).join('')
    }
    const deError = n.parent?.type === 'Property' && (n.parent.key?.name ?? n.parent.key?.value) === 'error'
    if (!texto || SQL.test(texto) || !(deError ? /[a-z]{3,}\s/i.test(texto) : /\s/.test(texto.trim()) && ESPANOL.test(texto) && texto.length >= 8)) return
    if (n.parent?.type === 'CallExpression' && /console\.\w+/.test(src.slice(...n.parent.callee.range))) return
    if (n.parent?.type === 'Property' && n.parent.key === n) return
    if (!vistos.has(texto)) vistos.set(texto, `${rel}:${src.slice(0, n.range[0]).split('\n').length}`)
  })
}
for (const [t, d] of vistos) console.log(`${d}\t${t.replace(/\n/g, '\\n')}`)
