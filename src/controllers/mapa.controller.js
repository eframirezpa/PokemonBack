// Mapas de combate: /api/partida/:id/mapa... (plan-mapas-combate.md)
//
// Solo existen para las partidas con partida_mapas encendido. Para las demás
// responden lo mismo que una ruta que no existe: la función no se anuncia.
const crypto = require('crypto')
const svc = require('../services/mapa.service')
const storage = require('../services/storage.service')

const NO_EXISTE = { error: 'Endpoint no encontrado' }
const CARPETA = 'mapas'
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** Sin el interruptor, estas rutas no existen */
const soloEncendido = async (req, res, next) => {
  try {
    if (!(await svc.encendido(req.params.id))) return res.status(404).json(NO_EXISTE)
    next()
  } catch (e) { next(e) }
}

/** La biblioteca y poner o quitar el mapa son cosa del DM de la partida */
const soloDm = (req, res, next) => {
  if (!req.partidaAcceso?.dueno) return res.status(403).json({ error: 'Solo el máster de la partida' })
  next()
}

const esDm = (req) => !!req.partidaAcceso?.dueno
// Las filas crudas de los tokens son para el servicio: no salen en la respuesta
const publico = ({ filasTokens: _f, ...resto }) => resto

// GET /mapa → el mapa puesto en la mesa y sus tokens (toda la mesa)
const getActivo = async (req, res, next) => {
  try { res.json(publico(await svc.activo(req.params.id, esDm(req)))) } catch (e) { next(e) }
}

// PATCH /mapa/activo { id_mapa } → lo pone en la mesa; null lo quita
const setActivo = async (req, res, next) => {
  try {
    const r = await svc.activar(req.params.id, req.body?.id_mapa ?? null)
    if (r.error) return res.status(404).json({ error: 'Ese mapa no existe' })
    res.json(publico(await svc.activo(req.params.id, true)))
  } catch (e) { next(e) }
}

// PUT /mapa/visible { visible } → el DM muestra u oculta el mapa a la mesa
const setVisible = async (req, res, next) => {
  try {
    const r = await svc.mostrar(req.params.id, req.body?.visible === true)
    if (r.error) return res.status(409).json({ error: 'No hay ningún mapa en la mesa' })
    res.json({ visible: req.body?.visible === true })
  } catch (e) { next(e) }
}

// GET /mapas → la biblioteca
const listar = async (req, res, next) => {
  try { res.json(await svc.listar(req.params.id)) } catch (e) { next(e) }
}

/** Carpeta de las imágenes de esta partida: una URL de otro sitio no entra */
const carpetaDe = (id_partida) => `${storage.prefijoPublico(CARPETA)}/${id_partida}/`

// POST /mapas/subida { tipo } → dónde subir la imagen.
// Con Storage, un permiso para subirla directo desde el navegador; sin él
// (desarrollo local), se manda a POST /mapas/imagen.
const pedirSubida = async (req, res, next) => {
  try {
    const ext = EXT[req.body?.tipo]
    if (!ext) return res.status(400).json({ error: 'El mapa debe ser una imagen PNG, JPG o WEBP' })
    const ruta = `${CARPETA}/${req.params.id}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`
    const firma = await storage.firmarSubida(ruta)
    res.json(firma ? { modo: 'firmada', ...firma } : { modo: 'directa' })
  } catch (e) { next(e) }
}

// POST /mapas/imagen (multipart, campo "imagen") → solo sin Storage
const subirImagen = async (req, res, next) => {
  try {
    const f = req.file
    const ext = EXT[f?.mimetype]
    if (!ext) return res.status(400).json({ error: 'El mapa debe ser una imagen PNG, JPG o WEBP' })
    const ruta = `${CARPETA}/${req.params.id}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`
    res.status(201).json({ url: await storage.uploadSprite(f.buffer, ruta, f.mimetype) })
  } catch (e) { next(e) }
}

// POST /mapas { nombre, imagen, ancho, alto, celda, offsetX, offsetY, ftCelda }
const crear = async (req, res, next) => {
  try {
    const b = req.body || {}
    if (typeof b.imagen !== 'string' || !b.imagen.startsWith(carpetaDe(req.params.id))) {
      return res.status(400).json({ error: 'La imagen del mapa no es válida' })
    }
    const r = await svc.crear(req.params.id, b)
    if (r.error === 'datos') return res.status(400).json({ error: 'Faltan el nombre o la cuadrícula del mapa' })
    if (r.error === 'tope') return res.status(409).json({ error: 'Hay demasiados mapas guardados: borra alguno' })
    res.status(201).json(r.mapa)
  } catch (e) { next(e) }
}

// PATCH /mapas/:idmapa { nombre?, celda?, offsetX?, offsetY?, ftCelda? }
const actualizar = async (req, res, next) => {
  try {
    const r = await svc.actualizar(req.params.id, req.params.idmapa, req.body || {})
    if (r.error === 'notfound') return res.status(404).json({ error: 'Ese mapa no existe' })
    if (r.error === 'datos') return res.status(400).json({ error: 'Faltan el nombre o la cuadrícula del mapa' })
    res.json(r.mapa)
  } catch (e) { next(e) }
}

// DELETE /mapas/:idmapa
const borrar = async (req, res, next) => {
  try {
    if (!(await svc.borrar(req.params.id, req.params.idmapa))) return res.status(404).json({ error: 'Ese mapa no existe' })
    res.status(204).end()
  } catch (e) { next(e) }
}

const errorDeToken = (res, error) => {
  if (error === 'datos')   return res.status(400).json({ error: 'Falta a quién mover' })
  if (error === 'sinmapa') return res.status(409).json({ error: 'No hay ningún mapa en la mesa' })
  if (error === 'fuera')   return res.status(400).json({ error: 'Esa casilla está fuera del mapa' })
  if (error === 'permiso') return res.status(403).json({ error: 'Solo puedes mover lo tuyo' })
  if (error === 'ocupada') return res.status(409).json({ error: 'Esa casilla ya está ocupada' })
  if (error === 'niebla')  return res.status(409).json({ error: 'Esa parte del mapa aún no está revelada' })
  if (error === 'zona')    return res.status(409).json({ error: 'No puedes entrar ahí' })
  if (error === 'turno')   return res.status(409).json({ error: 'No es tu turno' })
  if (error === 'lejos')   return res.status(409).json({ error: 'No te alcanza el movimiento para llegar ahí' })
  if (error === 'soloJugador') return res.status(409).json({ error: 'Cada jugador coloca lo suyo en el mapa' })
  if (error === 'inmovil')  return res.status(409).json({ error: 'En ese estado no puede moverse' })
  if (error === 'yacorrio') return res.status(409).json({ error: 'Ya corrió este turno' })
  if (error === 'sincombate') return res.status(409).json({ error: 'Solo se corre en combate' })
  if (error === 'sinentrenador') return res.status(409).json({ error: 'Primero coloca a tu entrenador en el mapa' })
  if (error === 'lejosentrenador') return res.status(409).json({ error: 'Tiene que aparecer a 30 ft o menos de su entrenador y a su vista' })
  if (error === 'encombate') return res.status(409).json({ error: 'En combate no se puede quitar del mapa' })
  if (error === 'muro')      return res.status(409).json({ error: 'Ahí hay un muro' })
  if (error === 'abismo')    return res.status(409).json({ error: 'Ahí hay un abismo: solo se cruza volando' })
  if (error === 'derribado') return res.status(409).json({ error: 'Está derribado: primero tiene que levantarse' })
  if (error === 'yaretiro')  return res.status(409).json({ error: 'Ya se retiró este turno' })
  if (error === 'sinmov')    return res.status(409).json({ error: 'No le queda movimiento para levantarse' })
  if (error === 'nada')    return res.status(409).json({ error: 'No hay movimiento que deshacer' })
  return res.status(400).json({ error: 'No se pudo mover' })
}

// PUT /mapa/token { tipo, ref, col, fila } → coloca o mueve (lo suyo, o el DM lo que sea)
const colocarToken = async (req, res, next) => {
  try {
    const r = await svc.colocar(req.params.id, req.user.user_id, esDm(req), req.body || {})
    if (r.error) return errorDeToken(res, r.error)
    // oportunidad: a quién le da un ataque de oportunidad este movimiento ([] casi siempre)
    res.json({ ...r.token, oportunidad: r.oportunidad, ...(r.peligro ? { peligro: true } : {}) })
  } catch (e) { next(e) }
}

// DELETE /mapa/token { tipo, ref } → lo saca del mapa
const quitarToken = async (req, res, next) => {
  try {
    const r = await svc.quitar(req.params.id, req.user.user_id, esDm(req), req.body || {})
    if (r.error) return errorDeToken(res, r.error)
    res.status(204).end()
  } catch (e) { next(e) }
}

// PUT /mapa/capa { capa: 'niebla' | 'zonas', valor, rect | todo } → el DM revela, tapa o marca zonas
const pintarCapa = async (req, res, next) => {
  try {
    const r = await svc.pintar(req.params.id, req.body || {})
    if (r.error === 'sinmapa') return res.status(409).json({ error: 'No hay ningún mapa en la mesa' })
    if (r.error) return res.status(400).json({ error: 'Falta qué pintar en el mapa' })
    res.json(r)
  } catch (e) { next(e) }
}

// PUT /mapa/figuras { figuras: [...] } → el DM deja las figuras pintadas sobre el mapa
const dibujarFiguras = async (req, res, next) => {
  try {
    const r = await svc.dibujar(req.params.id, req.body || {})
    if (r.error) return res.status(409).json({ error: 'No hay ningún mapa en la mesa' })
    res.json(r)
  } catch (e) { next(e) }
}

// POST /mapa/token/correr { tipo, ref } → ese turno se mueve el doble
const correrToken = async (req, res, next) => {
  try {
    const r = await svc.correr(req.params.id, req.user.user_id, esDm(req), req.body || {})
    if (r.error) return errorDeToken(res, r.error)
    res.json(r.token)
  } catch (e) { next(e) }
}

// POST /mapa/token/retirarse | levantarse { tipo, ref }; /reaccion { ref } (DM)
const accionDeToken = (fn, soloDm = false) => async (req, res, next) => {
  try {
    const r = soloDm ? await fn(req.params.id, req.body || {}) : await fn(req.params.id, req.user.user_id, esDm(req), req.body || {})
    if (r.error) return errorDeToken(res, r.error)
    res.json(r.token)
  } catch (e) { next(e) }
}
const retirarToken = accionDeToken(svc.retirarse)
const levantarToken = accionDeToken(svc.levantarse)
const reaccionToken = accionDeToken(svc.reaccionar, true)

// POST /mapa/token/deshacer { tipo, ref } → el DM devuelve un token a donde estaba
const deshacerToken = async (req, res, next) => {
  try {
    const r = await svc.deshacer(req.params.id, req.body || {})
    if (r.error) return errorDeToken(res, r.error)
    res.json(r.token)
  } catch (e) { next(e) }
}

module.exports = {
  dibujarFiguras, deshacerToken, correrToken, retirarToken, levantarToken, reaccionToken,
  pintarCapa,
  soloEncendido, soloDm, getActivo, setActivo, setVisible, listar, pedirSubida, subirImagen, crear, actualizar, borrar,
  colocarToken, quitarToken,
}
