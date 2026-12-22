const svc = require('../services/personaje.service')
const FEATURES = require('../lib/features_nivel')
const RUTA_USOS = require('../lib/path_usos')

// GET /api/personaje?id_partida=123  → personajes del usuario autenticado en esa partida
const getMine = async (req, res, next) => {
  try {
    const id_partida = Number(req.query.id_partida)
    if (!id_partida) return res.status(400).json({ error: 'id_partida requerido' })
    res.json(await svc.findByPartidaUser(id_partida, req.user.user_id))
  } catch (e) { next(e) }
}

const getById = async (req, res, next) => {
  try {
    const data = await svc.findById(req.params.id)
    if (!data) return res.status(404).json({ error: 'Personaje no encontrado' })
    res.json(data)
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/combate → HP actual / exhaust / dsts / dstf del personaje
const updateCombate = async (req, res, next) => {
  try {
    const { current_hp, delta_hp, tope_hp, exhaust_lvl, dsts, dstf, sr } = req.body
    res.json(await svc.updateCombate(req.params.id, { current_hp, delta_hp, tope_hp, exhaust_lvl, dsts, dstf, sr }) || {})
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/pokemon/:idpp/combate → HP actual / exhaust / dsts / dstf del pokémon
const updatePokemonCombate = async (req, res, next) => {
  try {
    const { current_hp, delta_hp, tope_hp, exhaust_lvl, dsts, dstf } = req.body
    res.json(await svc.updatePokemonCombate(req.params.idpp, { current_hp, delta_hp, tope_hp, exhaust_lvl, dsts, dstf }) || {})
  } catch (e) { next(e) }
}

// GET /api/personaje/party?id_partida=123 → personajes de la partida + pokémon del cinturón
const getParty = async (req, res, next) => {
  try {
    const id_partida = Number(req.query.id_partida)
    if (!id_partida) return res.status(400).json({ error: 'id_partida requerido' })
    const a = await require('../services/acceso.service').dePartida(id_partida, req.user)
    if (!a?.miembro) return res.status(403).json({ error: 'No estás en esa partida' })
    res.json(await svc.findParty(id_partida))
  } catch (e) { next(e) }
}

const getFull = async (req, res, next) => {
  try {
    const data = await svc.findFullById(req.params.id)
    if (!data) return res.status(404).json({ error: 'Personaje no encontrado' })
    res.json(data)
  } catch (e) { next(e) }
}

const getEquipo = async (req, res, next) => {
  try {
    const { parseCuracion, parsePP, parseEstado } = require('../lib/item_curacion')
    // `curacion` dice si el item se puede usar automáticamente (y con qué dados)
    const equipo = await svc.findEquipo(req.params.id)
    res.json(equipo.map(e => ({ ...e, curacion: parseCuracion(e), pp: parsePP(e), estado: parseEstado(e) })))
  } catch (e) { next(e) }
}

const ERRORES_TM = {
  notfound:     [404, 'Item no encontrado'],
  notm:         [400, 'Este item no es un TM'],
  pokemon:      [400, 'Elige uno de tus Pokémon'],
  incompatible: [400, 'Ese Pokémon no puede aprender este TM'],
  yasabe:       [400, 'Ese Pokémon ya sabe ese movimiento'],
  olvidar:      [400, 'Elige qué movimiento olvidar'],
}

// GET /api/personaje/:id/equipo/:idEquipo/tm
const candidatosTm = async (req, res, next) => {
  try {
    const r = await require('../services/tm_uso.service').candidatos(req.params.id, req.params.idEquipo, req.user.user_id)
    const err = ERRORES_TM[r.error]
    if (err) return res.status(err[0]).json({ error: err[1] })
    res.json(r)
  } catch (e) { next(e) }
}

// POST /api/personaje/:id/equipo/:idEquipo/tm  { id_personaje_pokemon, olvidar? }
const usarTm = async (req, res, next) => {
  try {
    const r = await require('../services/tm_uso.service').usar(req.params.id, req.params.idEquipo, req.user.user_id, req.body || {})
    const err = ERRORES_TM[r.error]
    if (err) return res.status(err[0]).json({ error: err[1] })
    res.json(r)
  } catch (e) { next(e) }
}

// POST /api/personaje/:id/equipo/:idEquipo/usar  { tipo, id_personaje, id_personaje_pokemon?, tirada? }
// Curación de la ruta (Nurse): la golosina del Pokéchef y Field Medic
const curacionRuta = async (req, res, next) => {
  try { res.json(await require('../services/item_curacion.service').curacionRuta(req.params.id)) } catch (e) { next(e) }
}

const ERRORES_CURA_RUTA = (r) => ({
  notfound:   [404, 'Tu ruta no tiene ese rasgo'],
  sinUsos:    [409, 'No te quedan usos'],
  objetivo:   [400, 'Objetivo no válido'],
  debilitado: [400, 'Un Pokémon debilitado solo se puede levantar con un Revive'],
  estado:     [400, 'Elige un estado no volátil que tenga el Pokémon'],
  tirada:     [400, r.min != null ? `La tirada debe estar entre ${r.min} y ${r.max}` : 'Tirada no válida'],
})

const usarGolosina = async (req, res, next) => {
  try {
    const r = await require('../services/item_curacion.service').usarGolosina(
      req.params.id, req.user.user_id, req.body || {}, req.body?.tirada)
    const e = r.error && ERRORES_CURA_RUTA(r)[r.error]
    if (e) return res.status(e[0]).json({ error: e[1] })
    res.json(r)
  } catch (e) { next(e) }
}

const primerosAuxilios = async (req, res, next) => {
  try {
    const r = await require('../services/item_curacion.service').primerosAuxilios(
      req.params.id, req.user.user_id, req.body || {}, req.body?.tirada, req.body?.estado)
    const e = r.error && ERRORES_CURA_RUTA(r)[r.error]
    if (e) return res.status(e[0]).json({ error: e[1] })
    res.json(r)
  } catch (e) { next(e) }
}

const usarItemCurativo = async (req, res, next) => {
  try {
    const r = await require('../services/item_curacion.service').usar(
      req.params.id, req.params.idEquipo, req.user.user_id, req.body || {}, req.body?.tirada)
    const err = {
      notfound:   [404, 'Item no encontrado'],
      noaplica:   [400, 'Este item no cura HP de forma automática'],
      objetivo:   [400, 'Objetivo no válido'],
      revive:     [400, 'Este item solo se usa sobre un Pokémon debilitado'],
      debilitado: [400, 'Un Pokémon debilitado solo se puede levantar con un Revive'],
      move:       [400, 'Elige un movimiento del Pokémon'],
      sinEstado:  [400, 'Ese ser vivo no tiene un estado que este item pueda curar'],
      estado:     [400, 'Elige qué estado curar'],
      lleno:      [400, 'Ese Pokémon ya tiene todos los PP'],
      tirada:     [400, r.min != null ? `La tirada debe estar entre ${r.min} y ${r.max}` : 'Tirada no válida'],
    }[r.error]
    if (err) return res.status(err[0]).json({ error: err[1] })
    res.json(r)
  } catch (e) { next(e) }
}

const getArmor = async (req, res, next) => {
  try { res.json(await svc.findArmor(req.params.id)) } catch (e) { next(e) }
}

const addArmor = async (req, res, next) => {
  try {
    if (!req.body.id_armor) return res.status(400).json({ error: 'id_armor requerido' })
    res.status(201).json(await svc.addArmor(req.params.id, req.body.id_armor))
  } catch (e) { next(e) }
}

const updateArmorInUse = async (req, res, next) => {
  try {
    res.json(await svc.setArmorInUse(req.params.id, req.params.idArmor, !!req.body.in_use))
  } catch (e) { next(e) }
}

const getPokemon = async (req, res, next) => {
  try {
    const { en_equipo } = req.query
    const filtro = en_equipo === undefined ? null
      : (en_equipo === '1' || en_equipo === 'true')
    res.json(await svc.findPokemon(req.params.id, filtro))
  } catch (e) { next(e) }
}

const getPokemonDetail = async (req, res, next) => {
  try {
    const data = await svc.findPokemonDetail(req.params.idpp)
    if (!data) return res.status(404).json({ error: 'Pokémon no encontrado' })
    res.json(data)
  } catch (e) { next(e) }
}

// Sin "En centro Pokémon" el entrenador no toca su cinturón ni su Femputadora
// (mover, liberar, transferir). El máster no tiene esa restricción. Responde
// el 403 y devuelve true si la operación debe pararse.
const NARRATIVA = 'La narrativa no permite hacer esto en este momento.'
const bloqueadoPorNarrativa = async (req, res) => {
  if (req.user?.role === 'master') return false
  if (await svc.enCentroPokemon(req.params.id)) return false
  res.status(403).json({ error: NARRATIVA, codigo: 'centro_pokemon' })
  return true
}

const updatePokemonEnEquipo = async (req, res, next) => {
  try {
    if (await bloqueadoPorNarrativa(req, res)) return
    const result = await svc.setPokemonEnEquipo(req.params.id, req.params.idpp, !!req.body.en_equipo)
    if (result && result.full) {
      return res.status(409).json({ error: `El cinturón ya tiene ${result.slots} Pokémon`, slots: result.slots })
    }
    if (!result) return res.status(404).json({ error: 'Pokémon no encontrado' })
    res.json(result)
  } catch (e) { next(e) }
}

// PATCH /personaje/:id/pokemon/:idpp/en-juego → marca / desmarca el Pokémon invocado
const updatePokemonEnJuego = async (req, res, next) => {
  try {
    const enJuego = !!req.body.en_juego
    // Con mapa: el que se regresa (o al que releva el que sale) tiene que estar cerca de su entrenador,
    // y su ficha se va del mapa. `mapa_quitados` le dice a la sala qué fichas quitar.
    const m = await require('../services/mapa.service').regresar(req.params.id, enJuego ? Number(req.params.idpp) : null, req.user.role !== 'master')
    if (m.error === 'lejosregresar') return res.status(409).json({ error: 'Tu Pokémon está muy lejos: para regresarlo tiene que estar a 30 ft o menos de ti y a tu vista' })
    const result = await svc.setPokemonEnJuego(req.params.id, req.params.idpp, enJuego)
    if (!result) return res.status(404).json({ error: 'Pokémon no encontrado' })
    res.json({ ...result, mapa_quitados: m.quitados })
  } catch (e) { next(e) }
}

// PATCH /personaje/:id/pokemon/:idpp/experiencia  { cantidad } → suma experiencia al Pokémon
const addPokemonExperience = async (req, res, next) => {
  try {
    const result = await svc.addPokemonExperience(req.params.idpp, req.body.cantidad)
    if (result.error === 'notfound')  return res.status(404).json({ error: 'Pokémon no encontrado' })
    if (result.error === 'amount')    return res.status(400).json({ error: 'Cantidad inválida' })
    if (result.error === 'max')       return res.status(409).json({ error: 'El Pokémon ya está en el nivel máximo' })
    if (result.error === 'nomargin')  return res.status(409).json({ error: 'No hay margen de experiencia para agregar' })
    if (result.error === 'toomuch')   return res.status(409).json({ error: `El máximo a agregar es ${result.max}`, max: result.max })
    res.json(result)
  } catch (e) { next(e) }
}

const addPokemon = async (req, res, next) => {
  try {
    const { id_pokemon, apodo, genero, id_nature, id_bond, move_ids, is_shiny, id_abilitie } = req.body
    if (!id_pokemon) return res.status(400).json({ error: 'id_pokemon requerido' })
    const created = await svc.addPokemon(req.params.id, { id_pokemon, apodo, genero, id_nature, id_bond, move_ids, is_shiny, id_abilitie })
    if (created?.error === 'starter') {
      return res.status(409).json({ error: 'Este personaje ya recibió su Pokémon inicial' })
    }
    if (!created) return res.status(404).json({ error: 'Pokémon no encontrado' })
    res.status(201).json(created)
  } catch (e) { next(e) }
}

// PATCH /personaje/:id/path-resource/:idb  { cantidad } → gasta puntos
const spendPathResource = async (req, res, next) => {
  try {
    const r = await svc.spendPathResource(req.params.id, req.params.idb, req.body.cantidad)
    if (r.error === 'notfound')     return res.status(404).json({ error: 'Recurso no encontrado' })
    if (r.error === 'insufficient') return res.status(409).json({ error: 'No quedan puntos suficientes', actual: r.actual })
    res.json(r)
  } catch (e) { next(e) }
}

// PUT /personaje/:id/path-resource/:idb  { actual } → fija el valor (el lápiz)
// Recursos que otorgan los feats ("Lucky Points"). Mismo contrato que los de
// ruta, pero viven en personaje_feat_bonus.
const spendFeatResource = async (req, res, next) => {
  try {
    const r = await svc.spendFeatResource(req.params.id, req.params.idb, req.body.cantidad)
    if (r.error === 'notfound')     return res.status(404).json({ error: 'Recurso no encontrado' })
    if (r.error === 'insufficient') return res.status(409).json({ error: 'No quedan puntos', actual: r.actual })
    res.json(r)
  } catch (e) { next(e) }
}

const setFeatResource = async (req, res, next) => {
  try {
    const r = await svc.setFeatResource(req.params.id, req.params.idb, req.body.actual)
    if (r.error === 'notfound') return res.status(404).json({ error: 'Recurso no encontrado' })
    res.json(r)
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/feature/:clave  → gasta un uso
// PUT   /api/personaje/:id/feature/:clave  → lo fija (el lápiz)
// Van por su propia ruta porque el contador es una columna del personaje, no
// una fila de personaje_feat_bonus como el resto de los bonos.
const spendFeature = async (req, res, next) => {
  try {
    const r = await FEATURES.gastarFeature(req.params.id, req.params.clave)
    if (r.error === 'notfound')     return res.status(404).json({ error: 'No tiene esa mejora' })
    if (r.error === 'insufficient') return res.status(409).json({ error: 'No te quedan usos', actual: r.actual })
    res.json(r)
  } catch (e) { next(e) }
}

const setFeature = async (req, res, next) => {
  try {
    const r = await FEATURES.fijarFeature(req.params.id, req.params.clave, req.body.actual)
    if (r.error === 'notfound') return res.status(404).json({ error: 'No tiene esa mejora' })
    res.json(r)
  } catch (e) { next(e) }
}

// PATCH/PUT /api/personaje/:id/pokemon/:idpp/feature/:clave → usos de ruta de
// UN Pokémon (Show Me What You've Got). Mismo trato que los del entrenador.
const spendFeaturePokemon = async (req, res, next) => {
  try {
    const r = await RUTA_USOS.gastarUsoDeRuta(req.params.id, req.params.clave, Number(req.params.idpp))
    if (r.error === 'notfound')     return res.status(404).json({ error: 'No tiene esa mejora' })
    if (r.error === 'insufficient') return res.status(409).json({ error: 'No te quedan usos', actual: r.actual })
    res.json(r)
  } catch (e) { next(e) }
}

const setFeaturePokemon = async (req, res, next) => {
  try {
    const r = await RUTA_USOS.fijarUsoDeRuta(req.params.id, req.params.clave, req.body.actual, Number(req.params.idpp))
    if (r.error === 'notfound') return res.status(404).json({ error: 'No tiene esa mejora' })
    res.json(r)
  } catch (e) { next(e) }
}

const setPathResource = async (req, res, next) => {
  try {
    const r = await svc.setPathResource(req.params.id, req.params.idb, req.body.actual)
    if (r.error === 'notfound') return res.status(404).json({ error: 'Recurso no encontrado' })
    res.json(r)
  } catch (e) { next(e) }
}

// ── Dados de golpe ──────────────────────────────────────────────────────────
// Mismas respuestas que los recursos de ruta: 404 si no existe, 409 si no
// quedan dados. El 409 devuelve el valor real para que la UI se reconcilie.
const responderDados = (res, r) => {
  if (r.error === 'notfound')     return res.status(404).json({ error: 'No encontrado' })
  if (r.error === 'insufficient') return res.status(409).json({ error: 'No quedan dados de golpe', actual: r.actual, maximo: r.maximo })
  res.json(r)
}

// PATCH /personaje/:id/hit-dice  { cantidad } → gasta dados del entrenador
const spendHitDice = async (req, res, next) => {
  try { responderDados(res, await svc.spendHitDice(req.params.id, req.body.cantidad)) }
  catch (e) { next(e) }
}

// PUT /personaje/:id/hit-dice  { actual } → fija los dados del entrenador
const setHitDice = async (req, res, next) => {
  try { responderDados(res, await svc.setHitDice(req.params.id, req.body.actual)) }
  catch (e) { next(e) }
}

// PATCH /personaje/:id/pokemon/:idpp/hit-dice  { cantidad } → gasta dados del Pokémon
const spendHitDicePokemon = async (req, res, next) => {
  try { responderDados(res, await svc.spendHitDicePokemon(req.params.id, req.params.idpp, req.body.cantidad)) }
  catch (e) { next(e) }
}

// PUT /personaje/:id/pokemon/:idpp/hit-dice  { actual } → fija los dados del Pokémon
const setHitDicePokemon = async (req, res, next) => {
  try { responderDados(res, await svc.setHitDicePokemon(req.params.id, req.params.idpp, req.body.actual)) }
  catch (e) { next(e) }
}

// PATCH /personaje/:id/pokemon/:idpp/bond-points  { cantidad } → gasta puntos
const spendBondPoints = async (req, res, next) => {
  try { responderDados(res, await svc.gastarBondPoints(req.params.id, req.params.idpp, req.body.cantidad)) }
  catch (e) { next(e) }
}

// PUT /personaje/:id/pokemon/:idpp/bond-points  { actual } → fija los puntos
const setBondPoints = async (req, res, next) => {
  try { responderDados(res, await svc.fijarBondPoints(req.params.id, req.params.idpp, req.body.actual)) }
  catch (e) { next(e) }
}

// GET /personaje/:id/pokemon/:idpp/bond → los tres vínculos entre los que puede moverse
const getBondOpciones = async (req, res, next) => {
  try {
    const r = await svc.bondOpciones(req.params.idpp)
    if (r.error === 'notfound') return res.status(404).json({ error: 'Pokémon no encontrado' })
    res.json(r)
  } catch (e) { next(e) }
}

// PUT /personaje/:id/pokemon/:idpp/bond  { bond_id } → mueve el vínculo un escalón
const updateBondPoints = async (req, res, next) => {
  try {
    const r = await svc.updateBondPoints(req.params.id, req.params.idpp, req.body.bond_id)
    if (r.error === 'notfound') return res.status(404).json({ error: 'Pokémon no encontrado' })
    if (r.error === 'fuera_de_rango') return res.status(400).json({ error: 'Solo se puede subir o bajar un nivel', opciones: r.opciones })
    res.json(r)
  } catch (e) { next(e) }
}

const getWeapon = async (req, res, next) => {
  try { res.json(await svc.findWeapon(req.params.id)) } catch (e) { next(e) }
}

const addWeapon = async (req, res, next) => {
  try {
    if (!req.body.id_weapon) return res.status(400).json({ error: 'id_weapon requerido' })
    res.status(201).json(await svc.addWeapon(req.params.id, req.body.id_weapon))
  } catch (e) { next(e) }
}

const updateWeaponInUse = async (req, res, next) => {
  try {
    res.json(await svc.setWeaponInUse(req.params.id, req.params.idWeapon, !!req.body.in_use))
  } catch (e) { next(e) }
}

const addEquipo = async (req, res, next) => {
  try {
    const { id_item, cantidad } = req.body
    if (!id_item) return res.status(400).json({ error: 'id_item requerido' })
    res.status(201).json(await svc.addEquipo(req.params.id, id_item, cantidad))
  } catch (e) { next(e) }
}

const updateEquipo = async (req, res, next) => {
  try {
    const data = await svc.updateEquipoCantidad(req.params.idEquipo, req.body.cantidad)
    if (!data) return res.status(404).json({ error: 'Item no encontrado' })
    res.json(data)
  } catch (e) { next(e) }
}

// GET /api/personaje/:id/feats → feats extra del personaje (con detalle)
const getFeats = async (req, res, next) => {
  try {
    res.json(await svc.findFeats(req.params.id))
  } catch (e) { next(e) }
}

// POST /api/personaje/:id/feats  { feat_id } → agrega un feat (solo General)
const addFeat = async (req, res, next) => {
  try {
    const feat_id = Number(req.body.feat_id)
    if (!feat_id) return res.status(400).json({ error: 'feat_id requerido' })
    const result = await svc.addFeat(req.params.id, feat_id, req.body.choices)
    if (result.error === 'notfound') return res.status(404).json({ error: 'Feat no encontrado' })
    if (result.error === 'type')     return res.status(400).json({ error: 'Solo se pueden agregar feats de tipo General u Origin' })
    if (result.error === 'duplicate') return res.status(409).json({ error: 'El personaje ya tiene ese rasgo' })
    if (result.error === 'choices')   return res.status(400).json({ error: 'Debes completar las elecciones del rasgo (atributos/habilidades)' })
    if (result.error === 'prereq')    return res.status(400).json({ error: 'El personaje no cumple los prerequisitos del rasgo' })
    if (result.error === 'terreno')   return res.status(400).json({ error: 'Debes elegir un terreno', opciones: result.opciones })
    res.status(201).json(result)
  } catch (e) { next(e) }
}

// POST /api/personaje/:id/specializations { id_specialization } → agrega una especialización y sus bonos
const addSpecialization = async (req, res, next) => {
  try {
    const id_specialization = Number(req.body.id_specialization)
    if (!id_specialization) return res.status(400).json({ error: 'id_specialization requerido' })
    const result = await svc.addSpecialization(req.params.id, id_specialization)
    if (result.error === 'notfound')  return res.status(404).json({ error: 'Especialización no encontrada' })
    if (result.error === 'duplicate') return res.status(409).json({ error: 'El personaje ya tiene esa especialización' })
    res.status(201).json(result)
  } catch (e) { next(e) }
}

// DELETE /api/personaje/:id/specializations/:idspec → elimina una especialización y sus bonos
const removeSpecialization = async (req, res, next) => {
  try {
    const ok = await svc.removeSpecialization(req.params.id, req.params.idspec)
    if (!ok) return res.status(404).json({ error: 'Especialización no encontrada' })
    res.json({ ok: true })
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/feats/:idpf/available { is_available } → alterna disponibilidad de un rasgo extra
const setFeatAvailable = async (req, res, next) => {
  try {
    const ok = await svc.setFeatAvailable(req.params.id, req.params.idpf, !!req.body.is_available)
    if (!ok) return res.status(404).json({ error: 'Rasgo no encontrado' })
    res.json({ ok: true })
  } catch (e) { next(e) }
}

// DELETE /api/personaje/:id/feats/:idpf → elimina un feat extra del personaje
const removeFeat = async (req, res, next) => {
  try {
    const ok = await svc.removeFeat(req.params.id, req.params.idpf)
    if (ok && ok.error === 'granted') {
      return res.status(409).json({ error: 'Ese rasgo lo otorgan el origen o el background y no se puede quitar' })
    }
    if (!ok) return res.status(404).json({ error: 'Rasgo no encontrado' })
    res.json({ ok: true })
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/pokedollars  { cantidad } → descuenta pokédollars (compra)
const spendPokedollars = async (req, res, next) => {
  try {
    const cantidad = Number(req.body.cantidad)
    if (!Number.isFinite(cantidad) || cantidad < 0) return res.status(400).json({ error: 'Cantidad inválida' })
    const result = await svc.spendPokedollars(req.params.id, cantidad)
    if (result.error === 'notfound')     return res.status(404).json({ error: 'Personaje no encontrado' })
    if (result.error === 'insufficient') return res.status(409).json({ error: 'No tienes suficientes pokédollars', pokedollars: result.pokedollars })
    res.json(result)
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/pokedollars/add  { cantidad } → suma pokédollars
const addPokedollars = async (req, res, next) => {
  try {
    const cantidad = Number(req.body.cantidad)
    if (!Number.isFinite(cantidad) || cantidad <= 0) return res.status(400).json({ error: 'Cantidad inválida' })
    const result = await svc.addPokedollars(req.params.id, cantidad)
    if (result.error === 'notfound') return res.status(404).json({ error: 'Personaje no encontrado' })
    if (result.error === 'toomuch')  return res.status(400).json({ error: `El máximo a agregar es ${result.max.toLocaleString()} ₽`, max: result.max })
    if (result.error === 'maxtotal') return res.status(409).json({ error: `No puedes superar ${result.max.toLocaleString()} ₽`, max: result.max, pokedollars: result.pokedollars })
    res.json(result)
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/centro-pokemon  { en_centro } → solo el máster
const setCentroPokemon = async (req, res, next) => {
  try {
    if (req.user?.role !== 'master') return res.status(403).json({ error: 'Solo el máster' })
    const data = await svc.setCentroPokemon(req.params.id, !!req.body.en_centro)
    if (!data) return res.status(404).json({ error: 'Personaje no encontrado' })
    res.json(data)
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/editable  { is_editable } → activa/desactiva la edición
const setEditable = async (req, res, next) => {
  try {
    const data = await svc.setEditable(req.params.id, !!req.body.is_editable)
    if (!data) return res.status(404).json({ error: 'Personaje no encontrado' })
    res.json(data)
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/inspirado  { inspirado } → marca/desmarca el punto de inspiración
const setInspirado = async (req, res, next) => {
  try {
    const data = await svc.setInspirado(req.params.id, !!req.body.inspirado)
    if (!data) return res.status(404).json({ error: 'Personaje no encontrado' })
    res.json(data)
  } catch (e) { next(e) }
}

// POST /api/personaje/:id/inspirado/usar → gasta el punto de inspiración (409 si no lo tiene)
const usarInspiracion = async (req, res, next) => {
  try {
    const data = await svc.usarInspiracion(req.params.id)
    if (!data) return res.status(409).json({ error: 'No tienes inspiración' })
    res.json(data)
  } catch (e) { next(e) }
}

// POST /api/personaje  { id_partida, nombre_personaje, personaje_origin, ... }
const create = async (req, res, next) => {
  try {
    const { id_partida, ...data } = req.body
    if (!id_partida) return res.status(400).json({ error: 'id_partida requerido' })
    const personaje = await svc.create(Number(id_partida), req.user.user_id, data)
    if (!personaje) return res.status(404).json({ error: 'No estás asociado a esta partida' })
    res.status(201).json(personaje)
  } catch (e) {
    // El origen o el background otorgan Skilled y no llegaron sus 3 elecciones:
    // es un error del cliente, no del servidor. La transacción ya hizo rollback.
    if (e.message === 'skilled_choices') {
      return res.status(400).json({ error: 'Faltan las elecciones del feat Skilled' })
    }
    // Mismo caso con el terreno del rasgo de cuna: sin elegirlo no se crea.
    if (e.message === 'specialization_id') {
      return res.status(400).json({ error: 'Falta elegir la especialidad' })
    }
    if (e.message === 'terrain_choice') {
      return res.status(400).json({ error: 'Falta elegir el terreno del rasgo' })
    }
    next(e)
  }
}

// GET /api/personaje/:id/pokemon/pending-rename → Pokémon recién recibidos
const pendingRenames = async (req, res, next) => {
  try {
    res.json(await svc.pendingRenames(req.params.id))
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/pokemon/:idpp/moves/:idrow/pp  { cantidad }
const spendMovePP = async (req, res, next) => {
  try {
    const r = await svc.spendMovePP(req.params.id, req.params.idpp, req.params.idrow, req.body.cantidad)
    if (r.error === 'cantidad')     return res.status(400).json({ error: 'Cantidad inválida' })
    if (r.error === 'notfound')     return res.status(404).json({ error: 'Movimiento no encontrado' })
    if (r.error === 'insufficient') return res.status(409).json({ error: 'No tiene suficientes PP', current_pp: r.current_pp })
    res.json(r)
  } catch (e) { next(e) }
}

// PUT /api/personaje/:id/pokemon/:idpp/moves/:idrow/pp  { current_pp, max_pp }
const setMovePP = async (req, res, next) => {
  try {
    const r = await svc.setMovePP(req.params.id, req.params.idpp, req.params.idrow, req.body.current_pp, req.body.max_pp)
    if (r.error === 'cantidad') return res.status(400).json({ error: 'Cantidad inválida' })
    if (r.error === 'notfound') return res.status(404).json({ error: 'Movimiento no encontrado' })
    res.json(r)
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/pokemon/:idpp/apodo  { apodo }
const renamePokemon = async (req, res, next) => {
  try {
    const r = await svc.renamePokemon(req.params.id, req.params.idpp, req.body.apodo)
    if (r.error === 'apodo')    return res.status(400).json({ error: 'El apodo no puede estar vacío' })
    if (r.error === 'notfound') return res.status(404).json({ error: 'Pokémon no encontrado' })
    res.json(r)
  } catch (e) { next(e) }
}

// POST /api/personaje/:id/pokemon/:idpp/pasiva-ruta { ability_id } → Guru nv 9
const addPasivaRuta = async (req, res, next) => {
  try {
    const r = await svc.addPasivaRuta(req.params.id, req.params.idpp, req.body?.ability_id)
    if (r.error === 'notfound') return res.status(404).json({ error: 'Tu ruta no da una segunda pasiva' })
    if (r.error === 'lleno')    return res.status(409).json({ error: 'Ya tiene sus dos pasivas' })
    if (r.error === 'opcion')   return res.status(400).json({ error: 'Esa habilidad no es de su especie' })
    res.json(r)
  } catch (e) { next(e) }
}

// POST /api/personaje/:id/pokemon/:idpp/companero-ruta → Ranger nv 9 (Partners)
const setCompaneroRuta = async (req, res, next) => {
  try {
    const r = await svc.setCompaneroRuta(req.params.id, req.params.idpp)
    if (r.error === 'notfound') return res.status(404).json({ error: 'Tu ruta no da un compañero' })
    if (r.error === 'pokemon')  return res.status(404).json({ error: 'Pokémon no encontrado' })
    if (r.error === 'ya')       return res.status(409).json({ error: 'Ya elegiste compañero; se cambia tras un descanso largo' })
    res.json(r)
  } catch (e) { next(e) }
}

// PUT /api/personaje/:id/path-eleccion/:idb { valor } → Type Master nv 9:
// la resistencia que tendrán sus Pokémon especializados. No se puede cambiar.
const setPathEleccion = async (req, res, next) => {
  try {
    const r = await svc.setPathEleccion(req.params.id, req.params.idb, req.body?.valor)
    if (r.error === 'notfound') return res.status(404).json({ error: 'Tu ruta no tiene esa elección' })
    if (r.error === 'ya')       return res.status(409).json({ error: `Ya elegiste ${r.elegido}: no se puede cambiar` })
    if (r.error === 'opcion')   return res.status(400).json({ error: 'Tiene que ser el tipo de una de tus especializaciones' })
    res.json(r)
  } catch (e) { next(e) }
}

// PUT /api/personaje/:id/pokemon/:idpp/path-skill { skill, nivel? }
// Hobbyist nv 15: la skill que la ruta le da a ESTE Pokémon. skill null vuelve
// a la general que se eligió al subir de nivel.
const setPathSkillPokemon = async (req, res, next) => {
  try {
    const r = await svc.setPathSkillPokemon(req.params.id, req.params.idpp, req.body?.skill ?? null, req.body?.nivel ?? null)
    if (r.error === 'sin_rasgo') return res.status(400).json({ error: 'La ruta del entrenador no da una skill a sus Pokémon' })
    if (r.error === 'skill')     return res.status(400).json({ error: 'Skill desconocida' })
    res.json(r)
  } catch (e) { next(e) }
}

// DELETE /api/personaje/:id/pokemon/:idpp → libera (borra) el Pokémon
const releasePokemon = async (req, res, next) => {
  try {
    if (await bloqueadoPorNarrativa(req, res)) return
    const r = await svc.releasePokemon(req.params.id, req.params.idpp)
    if (r.error === 'notfound') return res.status(404).json({ error: 'Pokémon no encontrado' })
    res.json(r)
  } catch (e) { next(e) }
}

// POST /api/personaje/:id/pokemon/:idpp/transfer  { id_personaje_destino }
const transferPokemon = async (req, res, next) => {
  try {
    if (await bloqueadoPorNarrativa(req, res)) return
    const destino = Number(req.body.id_personaje_destino)
    if (!destino) return res.status(400).json({ error: 'id_personaje_destino requerido' })
    const r = await svc.transferPokemonToPersonaje(req.params.id, req.params.idpp, destino)
    if (r.error === 'notfound')           return res.status(404).json({ error: 'Pokémon no encontrado' })
    if (r.error === 'personajenotfound')  return res.status(404).json({ error: 'Personaje destino no encontrado' })
    if (r.error === 'mismo')              return res.status(400).json({ error: 'El destino es el mismo entrenador' })
    res.json(r)
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/estados  { estados: [...] } → estados del entrenador
const setEstados = async (req, res, next) => {
  try {
    const r = await svc.setEstadosPersonaje(req.params.id, req.body?.estados, req.body?.meta)
    if (r.error) return res.status(404).json({ error: 'Personaje no encontrado' })
    res.json({ estados: r.estados, meta: r.meta })
  } catch (e) { next(e) }
}

// PATCH /api/personaje/:id/pokemon/:idpp/estados → estados de uno de sus Pokémon
const setEstadosPokemon = async (req, res, next) => {
  try {
    const r = await svc.setEstadosPokemon(req.params.id, req.params.idpp, req.body?.estados, req.body?.meta)
    if (r.error) return res.status(404).json({ error: 'Pokémon no encontrado' })
    res.json({ estados: r.estados, meta: r.meta })
  } catch (e) { next(e) }
}

module.exports = {
  usarItemCurativo, candidatosTm, usarTm, curacionRuta, usarGolosina, primerosAuxilios,
  setEstados, setEstadosPokemon,
  getMine, getParty, getById, getFull, updateCombate, updatePokemonCombate,
  getEquipo, addEquipo, updateEquipo,
  getArmor, addArmor, updateArmorInUse,
  getWeapon, addWeapon, updateWeaponInUse,
  spendPathResource, setPathResource, spendFeatResource, setFeatResource, spendFeature, setFeature, spendFeaturePokemon, setFeaturePokemon, updateBondPoints, getBondOpciones, spendBondPoints, setBondPoints,
  spendHitDice, setHitDice, spendHitDicePokemon, setHitDicePokemon,
  getPokemon, getPokemonDetail, updatePokemonEnEquipo, updatePokemonEnJuego, addPokemon, addPokemonExperience,
  setPathSkillPokemon, setPathEleccion, addPasivaRuta, setCompaneroRuta, renamePokemon, releasePokemon, transferPokemon, pendingRenames, spendMovePP, setMovePP,
  getFeats, addFeat, removeFeat, setFeatAvailable, setEditable, setCentroPokemon, setInspirado, usarInspiracion, spendPokedollars, addPokedollars,
  addSpecialization, removeSpecialization,
  create,
}
