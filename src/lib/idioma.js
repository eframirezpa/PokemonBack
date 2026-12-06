// Idioma de la petición. El front manda el que eligió el usuario en la
// cabecera Accept-Language ('es' o 'en'); sin ella, o con otro idioma, es
// español (el idioma por defecto de la app).
//
// Por ahora solo lo usa la preferencia guardada en "Mi cuenta". Las etapas
// siguientes del plan de idiomas lo usarán para los errores, los correos y los
// textos de catálogo traducidos (siempre como presentación: las columnas
// originales en inglés siguen siendo las que lee la lógica).
const IDIOMAS = ['es', 'en']
const POR_DEFECTO = 'es'

/** 'es' | 'en' a partir de un valor cualquiera ('en-US', 'EN', 'fr'…) */
const normalizarIdioma = (valor) => {
  const base = String(valor || '').trim().toLowerCase().split(/[-_]/)[0]
  return IDIOMAS.includes(base) ? base : null
}

/** El primero que se entienda de una cabecera Accept-Language */
const idiomaDeCabecera = (cabecera) => {
  for (const parte of String(cabecera || '').split(',')) {
    const i = normalizarIdioma(parte.split(';')[0])
    if (i) return i
  }
  return POR_DEFECTO
}

/** Middleware: deja req.idioma */
const conIdioma = (req, _res, next) => {
  req.idioma = idiomaDeCabecera(req.headers['accept-language'])
  next()
}

module.exports = { IDIOMAS, POR_DEFECTO, normalizarIdioma, idiomaDeCabecera, conIdioma }
