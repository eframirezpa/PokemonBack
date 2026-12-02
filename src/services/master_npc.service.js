const { query, transaction, SCHEMA } = require('../config/db')
const { STATS, rangoDeNivel, vidaDeNivel, rangoDeVida, fichaDePlantilla } = require('../lib/npc_monster')

const T    = `"${SCHEMA}"."master_npc"`
const TN   = `"${SCHEMA}"."nombres_npc"`
const TM   = `"${SCHEMA}"."npc_monster"`
const TS   = `"${SCHEMA}"."master_npc_stats"`
const TK   = `"${SCHEMA}"."master_npc_skill"`
const TF   = `"${SCHEMA}"."master_npc_feat"`
const TFB  = `"${SCHEMA}"."master_npc_feat_bonus"`
const TSK  = `"${SCHEMA}"."skills"`
const TFEATS = `"${SCHEMA}"."feats"`

const NIVEL_MIN = 1
const NIVEL_MAX = 20
const CARAS     = 20   // face1.png … face20.png en public/avatars

const dado = (caras) => Math.floor(Math.random() * caras) + 1
const entero = (v, min, max, porDefecto) => {
  const n = Math.floor(Number(v))
  if (!Number.isFinite(n)) return porDefecto
  return Math.max(min, Math.min(max, n))
}

const avatarAlAzar = () => `face${dado(CARAS)}.png`

/** Un nombre y un apellido cualesquiera de la bolsa, combinados */
const apodoAlAzar = async (run = query) => {
  const { rows } = await run(
    `SELECT
       (SELECT nombre_npc_valor FROM ${TN} WHERE nombre_npc_tipo = 'nombre'   ORDER BY random() LIMIT 1) AS nombre,
       (SELECT nombre_npc_valor FROM ${TN} WHERE nombre_npc_tipo = 'apellido' ORDER BY random() LIMIT 1) AS apellido`)
  const { nombre, apellido } = rows[0] || {}
  return [nombre, apellido].filter(Boolean).join(' ') || 'NPC sin nombre'
}

const plantilla = async (id_npc_monster, run = query) => {
  const { rows } = await run(`SELECT * FROM ${TM} WHERE npc_monster_id = $1`, [id_npc_monster])
  return rows[0] || null
}

/** Los tipos de NPC que se pueden crear, con el rango de niveles de cada uno */
const tipos = async () => {
  const { rows } = await query(
    `SELECT npc_monster_id, npc_monster_name_id, npc_monster_name, npc_monster_creature_type,
            npc_monster_sr, npc_monster_armor_class, npc_monster_hit_points
       FROM ${TM} ORDER BY npc_monster_id`)
  return rows.map(m => {
    const r = rangoDeNivel(m)
    return { ...m, nivel_min: r.min, nivel_max: r.max }
  })
}

/**
 * Lo que propone la ventana de creación. Sin tipo, solo un apodo y una cara
 * (el botón de "otro nombre"). Con tipo y nivel, además la vida ya tirada y la
 * ficha de la plantilla, lista para editar.
 *
 * @returns null si el tipo no existe; { error } si el nivel no es de ese tipo
 */
const sugerencia = async ({ id_npc_monster, level } = {}) => {
  const base = { apodo: await apodoAlAzar(), avatar: avatarAlAzar() }
  if (id_npc_monster == null || id_npc_monster === '') return base
  const monster = await plantilla(id_npc_monster)
  if (!monster) return null
  const rango = rangoDeNivel(monster)
  const nivel = Math.floor(Number(level))
  if (!Number.isFinite(nivel) || nivel < rango.min || nivel > rango.max) return { error: 'nivel', rango }
  const { rows: skills } = await query(`SELECT skill_id, skill_name, skill_related_ability FROM ${TSK}`)
  return {
    ...base, level: nivel, nivel_min: rango.min, nivel_max: rango.max,
    hp: vidaDeNivel(monster, nivel), hp_rango: rangoDeVida(monster, nivel),
    ficha: fichaDePlantilla(monster, skills), monster,
  }
}

const findByMaster = async (id_master) => {
  const { rows } = await query(
    `SELECT n.*, m.npc_monster_name, m.npc_monster_creature_type
       FROM ${T} n JOIN ${TM} m ON m.npc_monster_id = n.id_npc_monster
      WHERE n.id_master = $1 ORDER BY n.id_master_npc DESC`, [id_master])
  return rows
}

/**
 * La ficha completa: el NPC, su plantilla (de donde se leen acciones, rasgos,
 * equipo e idiomas), sus stats, las 18 habilidades y sus feats con lo elegido.
 */
const findById = async (id_master_npc, id_master) => {
  const { rows } = await query(
    `SELECT * FROM ${T} WHERE id_master_npc = $1 AND id_master = $2`, [id_master_npc, id_master])
  const npc = rows[0]
  if (!npc) return null
  const monster = await plantilla(npc.id_npc_monster)
  const { rows: st } = await query(`SELECT * FROM ${TS} WHERE id_master_npc = $1`, [id_master_npc])
  const { rows: skills } = await query(
    `SELECT s.skill_id, s.skill_name, s.skill_related_ability,
            COALESCE(k.npc_skill_pref, false)   AS npc_skill_pref,
            COALESCE(k.npc_skill_expert, false) AS npc_skill_expert,
            COALESCE(k.npc_skill_bonus, 0)      AS npc_skill_bonus
       FROM ${TSK} s LEFT JOIN ${TK} k ON k.id_skill = s.skill_id AND k.id_master_npc = $1
      ORDER BY s.skill_name`, [id_master_npc])
  const { rows: feats } = await query(
    `SELECT nf.master_npc_feat_id, nf.master_npc_feat_is_available AS is_available, f.*,
            COALESCE((
              SELECT json_agg(json_build_object(
                'id',    b.master_npc_feat_bonus_id,
                'type',  b.master_npc_feat_bonus_type,
                'llave', b.master_npc_feat_bonus_llave,
                'value', b.master_npc_feat_bonus_value
              ) ORDER BY b.master_npc_feat_bonus_id)
              FROM ${TFB} b WHERE b.master_npc_feat_bonus_master_npc_feat_id = nf.master_npc_feat_id
            ), '[]') AS bonos
       FROM ${TF} nf JOIN ${TFEATS} f ON f.feat_id = nf.feat_id
      WHERE nf.id_master_npc = $1
      ORDER BY nf.master_npc_feat_id`, [id_master_npc])
  const rango = monster ? rangoDeNivel(monster) : { min: NIVEL_MIN, max: NIVEL_MAX }
  return { ...npc, nivel_min: rango.min, nivel_max: rango.max, monster, stats: st[0] || null, skills, feats }
}

// ── Guardado de la ficha (dentro de la transacción de crear o editar) ──

const guardarStats = async (client, id_master_npc, stats = {}, saves = {}) => {
  const valores = STATS.map(k => entero(stats?.[k], 1, 30, 10))
  const profs   = STATS.map(k => !!saves?.[k])
  await client.query(
    `INSERT INTO ${TS} (id_master_npc, ${STATS.map(k => `npc_${k}`).join(', ')}, ${STATS.map(k => `npc_stats_${k}_prof`).join(', ')})
     VALUES ($1, ${STATS.map((_, i) => `$${i + 2}`).join(', ')}, ${STATS.map((_, i) => `$${i + 8}`).join(', ')})
     ON CONFLICT (id_master_npc) DO UPDATE SET
       ${STATS.map(k => `npc_${k} = EXCLUDED.npc_${k}, npc_stats_${k}_prof = EXCLUDED.npc_stats_${k}_prof`).join(', ')}`,
    [id_master_npc, ...valores, ...profs])
}

// Se guardan solo las habilidades que se salen de lo básico (competente,
// experto o con ajuste); las demás se leen como "nada" con el LEFT JOIN.
const guardarSkills = async (client, id_master_npc, skills = []) => {
  await client.query(`DELETE FROM ${TK} WHERE id_master_npc = $1`, [id_master_npc])
  const vistos = new Set()
  for (const s of (Array.isArray(skills) ? skills : [])) {
    const id = Number(s?.id_skill)
    if (!Number.isInteger(id) || vistos.has(id)) continue
    vistos.add(id)
    const expert = !!s.expert
    const pref = !!s.pref || expert   // no hay experto sin ser competente
    const bonus = entero(s.bonus, -20, 20, 0)
    if (!pref && !bonus) continue
    await client.query(
      `INSERT INTO ${TK} (id_master_npc, id_skill, npc_skill_pref, npc_skill_expert, npc_skill_bonus)
       SELECT $1, skill_id, $3, $4, $5 FROM ${TSK} WHERE skill_id = $2`,
      [id_master_npc, id, pref, expert, bonus])
  }
}

// Los feats se reemplazan enteros: la ventana manda la lista final con lo
// elegido en cada uno ([{ feat_id, bonos: [{ type, llave, value }] }]).
const guardarFeats = async (client, id_master_npc, feats = []) => {
  await client.query(`DELETE FROM ${TF} WHERE id_master_npc = $1`, [id_master_npc])
  const tomados = new Set()
  for (const f of (Array.isArray(feats) ? feats : [])) {
    const feat_id = Number(f?.feat_id)
    if (!Number.isInteger(feat_id)) continue
    const { rows } = await client.query(`SELECT feat_is_repeatable FROM ${TFEATS} WHERE feat_id = $1`, [feat_id])
    if (!rows.length) continue
    if (tomados.has(feat_id) && Number(rows[0].feat_is_repeatable) !== 1) continue
    tomados.add(feat_id)
    const { rows: ins } = await client.query(
      `INSERT INTO ${TF} (id_master_npc, feat_id) VALUES ($1, $2) RETURNING master_npc_feat_id`, [id_master_npc, feat_id])
    for (const b of (Array.isArray(f.bonos) ? f.bonos : [])) {
      await client.query(
        `INSERT INTO ${TFB} (master_npc_feat_bonus_master_npc_feat_id, master_npc_feat_bonus_type, master_npc_feat_bonus_llave, master_npc_feat_bonus_value)
         VALUES ($1, $2, $3, $4)`,
        [ins[0].master_npc_feat_id, b?.type ?? null, b?.llave ?? null, b?.value == null ? null : String(b.value)])
    }
  }
}

const texto = (v, max) => String(v ?? '').trim().slice(0, max)

/**
 * Crea el NPC con su ficha. El tipo y el nivel se fijan aquí y no se cambian
 * después; el resto llega ya editado desde la ventana. Lo que no venga se toma
 * de la plantilla, así que un cuerpo mínimo (tipo, nivel, apodo) también vale.
 *
 * @returns { npc } | { error: 'tipo' | 'nivel', rango }
 */
const create = async (id_master, d = {}) => {
  const monster = await plantilla(d.id_npc_monster)
  if (!monster) return { error: 'tipo' }
  const rango = rangoDeNivel(monster)
  const nivel = Math.floor(Number(d.level))
  if (!Number.isFinite(nivel) || nivel < rango.min || nivel > rango.max) return { error: 'nivel', rango }

  const { rows: catalogo } = await query(`SELECT skill_id, skill_name, skill_related_ability FROM ${TSK}`)
  const base = fichaDePlantilla(monster, catalogo)
  const vida = d.hp == null || d.hp === '' ? (vidaDeNivel(monster, nivel) ?? 1) : entero(d.hp, 0, 9999, 1)

  const id = await transaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO ${T} (id_master, id_npc_monster, master_npc_apodo, master_npc_level, master_npc_hp, master_npc_current_hp,
                         master_npc_avatar, master_npc_ac, master_npc_prof, master_npc_initiative, master_npc_speed, master_npc_notas)
       VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10,$11) RETURNING id_master_npc`,
      [id_master, monster.npc_monster_id, texto(d.apodo, 60) || 'NPC', nivel, vida,
       texto(d.avatar, 60) || avatarAlAzar(),
       entero(d.ac, 0, 40, base.ac), entero(d.prof, 0, 10, base.prof),
       entero(d.initiative, -10, 30, base.initiative), entero(d.speed, 0, 300, base.speed),
       texto(d.notas, 2000) || null])
    const nuevo = rows[0].id_master_npc
    await guardarStats(client, nuevo, d.stats ?? base.stats, d.saves ?? base.saves)
    await guardarSkills(client, nuevo, d.skills ?? base.skills)
    await guardarFeats(client, nuevo, d.feats)
    return nuevo
  })
  return { npc: await findById(id, id_master) }
}

/**
 * Edita al NPC. Ni el tipo ni el nivel se tocan: la vida se tiró con ellos y la
 * ficha salió de esa plantilla. Al bajar la vida máxima, la actual se recorta.
 * Las partes de la ficha que no vengan (stats, skills, feats) se dejan como están.
 */
const update = async (id_master_npc, id_master, d = {}) => {
  const actual = await findById(id_master_npc, id_master)
  if (!actual) return null
  const vida = entero(d.hp, 0, 9999, actual.master_npc_hp)
  await transaction(async (client) => {
    await client.query(
      `UPDATE ${T}
          SET master_npc_apodo = $3,
              master_npc_hp = $4,
              master_npc_current_hp = LEAST(master_npc_current_hp, $4),
              master_npc_avatar = $5,
              master_npc_ac = $6, master_npc_prof = $7, master_npc_initiative = $8, master_npc_speed = $9,
              master_npc_notas = $10,
              updated_at = now()
        WHERE id_master_npc = $1 AND id_master = $2`,
      [id_master_npc, id_master, texto(d.apodo, 60) || actual.master_npc_apodo, vida,
       texto(d.avatar, 60) || actual.master_npc_avatar,
       entero(d.ac, 0, 40, actual.master_npc_ac), entero(d.prof, 0, 10, actual.master_npc_prof),
       entero(d.initiative, -10, 30, actual.master_npc_initiative), entero(d.speed, 0, 300, actual.master_npc_speed),
       d.notas === undefined ? actual.master_npc_notas : (texto(d.notas, 2000) || null)])
    if (d.stats || d.saves) {
      const st = actual.stats || {}
      // Lo que no venga de un stat suelto se queda con lo que tenía
      await guardarStats(client, id_master_npc,
        { ...Object.fromEntries(STATS.map(k => [k, st[`npc_${k}`]])), ...(d.stats || {}) },
        { ...Object.fromEntries(STATS.map(k => [k, st[`npc_stats_${k}_prof`]])), ...(d.saves || {}) })
    }
    if (d.skills) await guardarSkills(client, id_master_npc, d.skills)
    if (d.feats)  await guardarFeats(client, id_master_npc, d.feats)
  })
  return findById(id_master_npc, id_master)
}

/** La vida que le queda tras los golpes de la partida */
const setCombate = async (id_master_npc, current_hp) => {
  const { rows } = await query(
    `UPDATE ${T}
        SET master_npc_current_hp = GREATEST(0, LEAST(master_npc_hp, $2)), updated_at = now()
      WHERE id_master_npc = $1
      RETURNING *`,
    [id_master_npc, Math.max(0, Math.floor(Number(current_hp) || 0))])
  return rows[0] || null
}

const remove = async (id_master_npc, id_master) => {
  const { rowCount } = await query(
    `DELETE FROM ${T} WHERE id_master_npc = $1 AND id_master = $2`, [id_master_npc, id_master])
  return rowCount > 0
}

module.exports = {
  NIVEL_MIN, NIVEL_MAX, avatarAlAzar, apodoAlAzar, tipos, sugerencia,
  findByMaster, findById, create, update, setCombate, remove,
}
