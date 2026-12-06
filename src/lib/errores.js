// Errores traducidos (plan de idiomas, etapa 3).
//
// Las rutas siguen respondiendo { error: 'texto en español' }: este middleware
// envuelve res.json y, si el texto está en errores_catalogo.json, le agrega su
// `code` y lo cambia al idioma de la petición (req.idioma, de Accept-Language).
// Así no hubo que tocar las ~600 respuestas de error una por una, y el front
// puede seguir mostrando data.error tal cual o decidir por data.code.
//
// Mensajes con datos (`La tirada debe estar entre ${min} y ${max}`) quedan en
// el catálogo con {{variables}}: se reconocen por patrón y se rellenan en el
// otro idioma con lo mismo.
//
// Un mensaje nuevo que no esté en el catálogo sale tal cual (en español) y sin
// code. Para agregarlo: node scripts/extraer-errores.mjs lista los textos del
// back; se suma su entrada { es, en } aquí y test/errores.test.js comprueba
// que las variables coincidan.
const CATALOGO = require('./errores_catalogo.json')
const { POR_DEFECTO } = require('./idioma')

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const VAR = /\{\{(\w+)\}\}/g

const exactos = new Map()   // texto → code (es y en, para no traducir dos veces)
const patrones = []         // [regex, code] de los que llevan variables
for (const [code, textos] of Object.entries(CATALOGO)) {
  for (const texto of Object.values(textos)) {
    if (VAR.test(texto)) {
      VAR.lastIndex = 0
      const re = new RegExp('^' + escapar(texto).replace(/\\\{\\\{(\w+)\\\}\\\}/g, '(?<$1>[\\s\\S]+?)') + '$')
      patrones.push([re, code])
    } else exactos.set(texto, code)
  }
}

/** { code, vars } del texto, o null si no está en el catálogo */
const reconocer = (texto) => {
  if (typeof texto !== 'string') return null
  if (exactos.has(texto)) return { code: exactos.get(texto), vars: {} }
  for (const [re, code] of patrones) {
    const m = texto.match(re)
    if (m) return { code, vars: m.groups || {} }
  }
  return null
}

/** El texto de un code en un idioma, con sus variables */
const textoError = (code, idioma = POR_DEFECTO, vars = {}) => {
  const e = CATALOGO[code]
  if (!e) return null
  return (e[idioma] || e[POR_DEFECTO]).replace(VAR, (_, k) => vars[k] ?? '')
}

/** El mismo error en otro idioma, con su code. Lo que no conoce lo deja igual. */
const traducirError = (texto, idioma = POR_DEFECTO) => {
  const r = reconocer(texto)
  return r ? { error: textoError(r.code, idioma, r.vars), code: r.code } : { error: texto }
}

/** Middleware: traduce body.error y agrega body.code en las respuestas JSON */
const conErroresTraducidos = (req, res, next) => {
  const json = res.json.bind(res)
  res.json = (body) => {
    if (body && typeof body === 'object' && !Array.isArray(body) && typeof body.error === 'string') {
      const t = traducirError(body.error, req.idioma)
      if (t.code) body = { ...body, error: t.error, code: body.code ?? t.code }
    }
    return json(body)
  }
  next()
}

module.exports = { CATALOGO, reconocer, textoError, traducirError, conErroresTraducidos }
