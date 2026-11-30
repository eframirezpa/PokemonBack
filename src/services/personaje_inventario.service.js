// Mochila, armaduras, armas y billetera del personaje.
// Salió de personaje.service.js (2026-11-29), que lo sigue exportando: quien
// lo importaba de allí no nota la diferencia.
const { query, transaction, SCHEMA } = require('../config/db')
const T   = `"${SCHEMA}"."personaje"`
const TS  = `"${SCHEMA}"."personaje_stats"`
const TEQ = `"${SCHEMA}"."personaje_equipo"`
const TAR = `"${SCHEMA}"."personaje_armor"`
const TW  = `"${SCHEMA}"."personaje_weapon"`
const TARMOR  = `"${SCHEMA}"."armor_types"`
const TWEAPON = `"${SCHEMA}"."weapon_types"`

// Topes de mochila y billetera (espejo de front/src/components/Mochila.jsx)
const MIN_ITEM_QTY = 1                  // mínimo por item al agregarlo

const MAX_ITEM_QTY = 999                // máximo por item (tope del stack)

const MAX_POKEDOLLARS_ADD = 50000000    // máximo a agregar de una vez

const MAX_POKEDOLLARS_TOTAL = 999999999 // máximo que se puede llegar a tener

const ABIL = ['dex', 'str', 'con', 'int', 'wis', 'cha']

const norm = (s) => (s || '').toLowerCase().trim()

// ── Armaduras del personaje ──────────────────────────────────────
const computeArmorAC = (armor, dexMod) => {
  let ac = armor.armor_type_base_ac || 0
  if (armor.armor_type_uses_dex_modifier === 1) {
    const max = armor.armor_type_max_dex_modifier
    ac += (max != null) ? Math.min(dexMod, max) : dexMod
  }
  if (armor.armor_type_ac_bonus != null) ac += armor.armor_type_ac_bonus
  return ac
}

const findArmor = async (id_personaje) => {
  const { rows } = await query(
    `SELECT pa.id_personaje_armor, pa.personaje_armor_in_use, a.*
     FROM ${TAR} pa JOIN ${TARMOR} a ON a.armor_type_id = pa.id_armor
     WHERE pa.id_personaje = $1
     ORDER BY pa.id_personaje_armor`,
    [id_personaje]
  )
  return rows
}

const addArmor = async (id_personaje, id_armor) => {
  const { rows } = await query(
    `INSERT INTO ${TAR} (id_armor, id_personaje, personaje_armor_in_use)
     VALUES ($1, $2, false) RETURNING *`,
    [id_armor, id_personaje]
  )
  return rows[0]
}

// Marca/desmarca una armadura como en uso (solo una activa) y recalcula el AC
const setArmorInUse = async (id_personaje, id_personaje_armor, in_use) => {
  return transaction(async (client) => {
    if (in_use) {
      await client.query(`UPDATE ${TAR} SET personaje_armor_in_use = false WHERE id_personaje = $1`, [id_personaje])
      await client.query(`UPDATE ${TAR} SET personaje_armor_in_use = true WHERE id_personaje_armor = $1`, [id_personaje_armor])
    } else {
      await client.query(`UPDATE ${TAR} SET personaje_armor_in_use = false WHERE id_personaje_armor = $1`, [id_personaje_armor])
    }
    // Recalcular AC con la armadura en uso (si hay)
    const { rows: ar } = await client.query(
      `SELECT a.* FROM ${TAR} pa JOIN ${TARMOR} a ON a.armor_type_id = pa.id_armor
       WHERE pa.id_personaje = $1 AND pa.personaje_armor_in_use = true LIMIT 1`,
      [id_personaje]
    )
    let ac = null
    if (ar[0]) {
      const { rows: st } = await client.query(
        `SELECT personaje_dex, personaje_dex_bonus FROM ${TS} WHERE id_personaje = $1`, [id_personaje]
      )
      const dexFinal = (st[0]?.personaje_dex || 0) + (st[0]?.personaje_dex_bonus || 0)
      ac = computeArmorAC(ar[0], Math.floor((dexFinal - 10) / 2))
    }
    await client.query(`UPDATE ${T} SET personaje_ac = $1 WHERE id_personaje = $2`, [ac, id_personaje])
    return { id_personaje_armor, personaje_armor_in_use: in_use, personaje_ac: ac }
  })
}

// ── Armas del personaje ──────────────────────────────────────────
const isOneHanded = (handUse) => (handUse || '').toLowerCase().includes('one-handed')

const findWeapon = async (id_personaje) => {
  const { rows } = await query(
    `SELECT pw.id_personaje_weapon, pw.personaje_weapon_in_use, pw.personaje_weapon_prof,
            pw.personaje_weapon_prof_feat_id, w.*
     FROM ${TW} pw JOIN ${TWEAPON} w ON w.weapon_type_id = pw.id_weapon
     WHERE pw.id_personaje = $1
     ORDER BY pw.id_personaje_weapon`,
    [id_personaje]
  )
  return rows
}

// Alta desde la mochila: sin proficiencia. Solo la dan la creación del personaje
// y los feats que otorgan "weapon prof".
const addWeapon = async (id_personaje, id_weapon) => {
  const { rows } = await query(
    `INSERT INTO ${TW} (id_weapon, id_personaje, personaje_weapon_in_use, personaje_weapon_prof)
     VALUES ($1, $2, false, false) RETURNING *`,
    [id_weapon, id_personaje]
  )
  return rows[0]
}

// Equipar/desequipar: 2 armas si son one-handed, 1 si no
const setWeaponInUse = async (id_personaje, id_personaje_weapon, in_use) => {
  return transaction(async (client) => {
    if (!in_use) {
      await client.query(`UPDATE ${TW} SET personaje_weapon_in_use = false WHERE id_personaje_weapon = $1`, [id_personaje_weapon])
      return { applied: true, in_use: false }
    }
    const { rows: tgt } = await client.query(
      `SELECT w.weapon_type_hand_use FROM ${TW} pw JOIN ${TWEAPON} w ON w.weapon_type_id = pw.id_weapon
       WHERE pw.id_personaje_weapon = $1`, [id_personaje_weapon]
    )
    if (!tgt[0]) return { applied: false, reason: 'notfound' }
    const targetOneHanded = isOneHanded(tgt[0].weapon_type_hand_use)

    const { rows: inUse } = await client.query(
      `SELECT pw.id_personaje_weapon, w.weapon_type_hand_use
       FROM ${TW} pw JOIN ${TWEAPON} w ON w.weapon_type_id = pw.id_weapon
       WHERE pw.id_personaje = $1 AND pw.personaje_weapon_in_use = true AND pw.id_personaje_weapon <> $2`,
      [id_personaje, id_personaje_weapon]
    )

    if (!targetOneHanded) {
      // two-handed: solo esta
      await client.query(`UPDATE ${TW} SET personaje_weapon_in_use = false WHERE id_personaje = $1`, [id_personaje])
      await client.query(`UPDATE ${TW} SET personaje_weapon_in_use = true WHERE id_personaje_weapon = $1`, [id_personaje_weapon])
      return { applied: true, in_use: true }
    }

    // one-handed: máximo 2, las otras en uso deben ser one-handed
    const oneHandedInUse = inUse.filter(w => isOneHanded(w.weapon_type_hand_use))
    if (oneHandedInUse.length >= 2) return { applied: false, reason: 'max' }

    const twoHandedIds = inUse.filter(w => !isOneHanded(w.weapon_type_hand_use)).map(w => w.id_personaje_weapon)
    if (twoHandedIds.length) {
      await client.query(`UPDATE ${TW} SET personaje_weapon_in_use = false WHERE id_personaje_weapon = ANY($1::int[])`, [twoHandedIds])
    }
    await client.query(`UPDATE ${TW} SET personaje_weapon_in_use = true WHERE id_personaje_weapon = $1`, [id_personaje_weapon])
    return { applied: true, in_use: true }
  })
}

// Items (mochila) del personaje con info del item
const findEquipo = async (id_personaje) => {
  const { rows } = await query(
    `SELECT eq.id_personaje_equipo, eq.id_item, eq.personaje_equipo_cantidad AS cantidad,
            i.item_name, i.item_type, i.item_description, i.item_cost, i.item_media_sprite
     FROM ${TEQ} eq
     JOIN "${SCHEMA}"."items" i ON i.item_id = eq.id_item
     WHERE eq.id_personaje = $1
     ORDER BY i.item_name`,
    [id_personaje]
  )
  return rows
}

// Agrega un item a la mochila (suma a la cantidad si ya existe)
const addEquipo = async (id_personaje, id_item, cantidad) => {
  const c = Math.min(MAX_ITEM_QTY, Math.max(MIN_ITEM_QTY, Math.floor(Number(cantidad)) || MIN_ITEM_QTY))
  const { rows: ex } = await query(
    `SELECT id_personaje_equipo, personaje_equipo_cantidad FROM ${TEQ}
     WHERE id_personaje = $1 AND id_item = $2`,
    [id_personaje, id_item]
  )
  if (ex[0]) {
    // El stack no puede pasar del tope, aunque se agregue varias veces
    const total = Math.min(MAX_ITEM_QTY, (Number(ex[0].personaje_equipo_cantidad) || 0) + c)
    const { rows } = await query(
      `UPDATE ${TEQ} SET personaje_equipo_cantidad = $1 WHERE id_personaje_equipo = $2 RETURNING *`,
      [total, ex[0].id_personaje_equipo]
    )
    return rows[0]
  }
  const { rows } = await query(
    `INSERT INTO ${TEQ} (id_personaje, id_item, personaje_equipo_cantidad)
     VALUES ($1, $2, $3) RETURNING *`,
    [id_personaje, id_item, c]
  )
  return rows[0]
}

// Actualiza la cantidad de un item (no permite negativos)
const updateEquipoCantidad = async (id_personaje_equipo, cantidad) => {
  const c = Math.min(MAX_ITEM_QTY, Math.max(0, Math.floor(Number(cantidad)) || 0))
  const { rows } = await query(
    `UPDATE ${TEQ} SET personaje_equipo_cantidad = $1 WHERE id_personaje_equipo = $2 RETURNING *`,
    [c, id_personaje_equipo]
  )
  return rows[0] || null
}

// Descuenta pokédollars al personaje. Requiere tener pokédollars suficientes (>= cantidad a gastar).
// Devuelve { error, pokedollars } o { pokedollars } con el nuevo saldo.
const spendPokedollars = async (id_personaje, cantidad) => {
  const amt = Math.max(0, Math.floor(Number(cantidad) || 0))
  const { rows } = await query(`SELECT pokedollars_personaje FROM ${T} WHERE id_personaje = $1`, [id_personaje])
  if (!rows[0]) return { error: 'notfound' }
  const actual = Number(rows[0].pokedollars_personaje) || 0
  if (actual < amt) return { error: 'insufficient', pokedollars: actual }
  const nuevo = actual - amt
  await query(`UPDATE ${T} SET pokedollars_personaje = $1 WHERE id_personaje = $2`, [nuevo, id_personaje])
  return { pokedollars: nuevo }
}

// Suma pokédollars al personaje. Devuelve { error } o { pokedollars } con el nuevo saldo.
const addPokedollars = async (id_personaje, cantidad) => {
  const amt = Math.max(0, Math.floor(Number(cantidad) || 0))
  if (amt > MAX_POKEDOLLARS_ADD) return { error: 'toomuch', max: MAX_POKEDOLLARS_ADD }
  const { rows } = await query(`SELECT pokedollars_personaje FROM ${T} WHERE id_personaje = $1`, [id_personaje])
  if (!rows[0]) return { error: 'notfound' }
  const actual = Number(rows[0].pokedollars_personaje) || 0
  // El saldo no puede pasar del tope, aunque cada operación esté dentro del límite
  if (actual + amt > MAX_POKEDOLLARS_TOTAL) {
    return { error: 'maxtotal', max: MAX_POKEDOLLARS_TOTAL, pokedollars: actual }
  }
  const nuevo = actual + amt
  await query(`UPDATE ${T} SET pokedollars_personaje = $1 WHERE id_personaje = $2`, [nuevo, id_personaje])
  return { pokedollars: nuevo }
}

module.exports = {
  norm,
  findArmor,
  addArmor,
  setArmorInUse,
  findWeapon,
  addWeapon,
  setWeaponInUse,
  findEquipo,
  addEquipo,
  updateEquipoCantidad,
  spendPokedollars,
  addPokedollars,
}
