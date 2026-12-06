const { query, transaction, SCHEMA } = require('../config/db')
const { recalcularSeguro } = require('./trainer_level.service')

// Tablas del master (copia de las de personaje_pokemon, atadas al usuario master)
const TMP  = `"${SCHEMA}"."master_pokemon"`
const TMPS = `"${SCHEMA}"."master_pokemon_stats"`
const TMPSK = `"${SCHEMA}"."master_pokemon_skills"`
const TMPM = `"${SCHEMA}"."master_pokemon_moves"`
const TMPP = `"${SCHEMA}"."master_pokemon_pasiva"`
const TMPF  = `"${SCHEMA}"."master_pokemon_feat"`
const TMPFB = `"${SCHEMA}"."master_pokemon_feat_bonus"`
const TFEATS = `"${SCHEMA}"."feats"`
// Catálogos compartidos
const TPOKEDEX = `"${SCHEMA}"."pokemon"`
const TPTYPES  = `"${SCHEMA}"."pokemon_types"`
const TSKILLS  = `"${SCHEMA}"."skills"`
const TNAT     = `"${SCHEMA}"."natures"`
const TMOVES   = `"${SCHEMA}"."moves"`
const TABIL    = `"${SCHEMA}"."abilities"`
const TBONDS   = `"${SCHEMA}"."bonds"`
const TLEVELS  = `"${SCHEMA}"."pokemon_levels"`
const TEXP     = `"${SCHEMA}"."pokemon_experience_levels"`
const TEVO     = `"${SCHEMA}"."evolution"`
const TITEM    = `"${SCHEMA}"."items"`

const STAT_KEYS = ['dex', 'str', 'con', 'int', 'wis', 'cha']
const STRUGGLE_ID = 705
const splitList = s => (s || '').split(',').map(x => x.trim()).filter(Boolean)
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min
// Columna de movimientos por nivel de "New Moves" en la tabla pokemon
const { claveMove, SQL_CLAVE_MOVE } = require('../lib/move_name')
const NEW_MOVE_COL = { 2: 'pokemon_moves_level2', 6: 'pokemon_moves_level6', 10: 'pokemon_moves_level10', 14: 'pokemon_moves_level14', 18: 'pokemon_moves_level18' }

const norm = (s) => (s || '').toLowerCase().trim()

// Ajuste de naturaleza: +valor a la ability que sube, valor (negativo) a la que baja
const computeNatureAdj = async (id_nat) => {
  const adj = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }
  if (id_nat == null) return adj
  const { rows } = await query(`SELECT * FROM ${TNAT} WHERE nature_id = $1`, [id_nat])
  const n = rows[0]
  if (n) {
    const inc = norm(n.nature_effect_increase), dec = norm(n.nature_effect_decrease)
    if (adj[inc] !== undefined) adj[inc] += Number(n.nature_effect_increase_value) || 0
    if (adj[dec] !== undefined) adj[dec] += Number(n.nature_effect_decrease_value) || 0
  }
  return adj
}
const generoTextOf = (g) => g === 'F' ? 'Female' : g === 'M' ? 'Male' : 'Sin género'

// Reescribe las URLs relativas de media a absolutas (igual que en personaje.service)
const MEDIA_FIELDS = ['pokemon_media_main', 'pokemon_media_main_shiny', 'pokemon_media_sprite', 'pokemon_media_sprite_shiny']
const fixMedia = (row) => {
  if (!row) return row
  const abs = MEDIA_FIELDS.map(f => row[f]).find(u => u && u.startsWith('http') && u.includes('/assets'))
  const base = abs ? abs.split('/assets')[0] : ''
  if (base) for (const f of MEDIA_FIELDS) {
    if (row[f] && row[f].startsWith('/')) row[f] = base + row[f]
  }
  return row
}

// Lista de Pokémon del master (opcionalmente filtrando por cinturón)
const findPokemon = async (id_master, enEquipo = null) => {
  const params = [id_master]
  let cond = ''
  if (enEquipo !== null) { params.push(enEquipo); cond = ` AND mp.pokemon_en_equipo = $${params.length}` }
  const { rows } = await query(
    `SELECT mp.id_master_pokemon, mp.id_pokemon, mp.pokemon_apodo, mp.pokemon_level,
            mp.pokemon_experiencia, mp.pokemon_en_equipo, mp.pokemon_is_shiny, mp.personaje_pokemon_is_in_game,
            mp.personaje_pokemon_type_1, mp.personaje_pokemon_type_2,
            t1.pokemon_types_name AS type_1_name, t2.pokemon_types_name AS type_2_name,
            pk.pokemon_name, pk.pokemon_media_sprite, pk.pokemon_media_sprite_shiny,
            pk.pokemon_media_main, pk.pokemon_media_main_shiny
     FROM ${TMP} mp
     JOIN ${TPOKEDEX} pk ON pk.pokemon_id = mp.id_pokemon
     LEFT JOIN ${TPTYPES} t1 ON t1.pokemon_types_id = mp.personaje_pokemon_type_1
     LEFT JOIN ${TPTYPES} t2 ON t2.pokemon_types_id = mp.personaje_pokemon_type_2
     WHERE mp.id_master = $1${cond}
     ORDER BY mp.id_master_pokemon`,
    params
  )
  return rows.map(fixMedia)
}

// Detalle completo de un Pokémon del master (tipo pokédex, con datos persistidos)
const findPokemonDetail = async (id_master_pokemon) => {
  const { rows } = await query(
    `SELECT mp.*, pk.pokemon_name, pk.pokemon_type_1, pk.pokemon_type_2, pk.pokemon_gender, pk.pokemon_min_level,
            pk.pokemon_sr, pk.pokemon_size,
            pk.pokemon_media_main, pk.pokemon_media_main_shiny, pk.pokemon_media_sprite,
            n.nature_name, n.nature_effect_increase, n.nature_effect_increase_value,
            n.nature_effect_decrease, n.nature_effect_decrease_value,
            b.bond_name, b.bond_description,
            hi.item_name AS held_item_name, hi.item_type AS held_item_type,
            hi.item_media_sprite AS held_item_sprite,
            t1.pokemon_types_name AS type_1_name, t2.pokemon_types_name AS type_2_name
     FROM ${TMP} mp
     JOIN ${TPOKEDEX} pk ON pk.pokemon_id = mp.id_pokemon
     LEFT JOIN ${TNAT} n ON n.nature_id = mp.personaje_pokemon_nature
     LEFT JOIN ${TBONDS} b ON b.bond_id = mp.personaje_pokemon_bond
     LEFT JOIN ${TITEM} hi ON hi.item_id = mp.personaje_pokemon_held_item
     LEFT JOIN ${TPTYPES} t1 ON t1.pokemon_types_id = mp.personaje_pokemon_type_1
     LEFT JOIN ${TPTYPES} t2 ON t2.pokemon_types_id = mp.personaje_pokemon_type_2
     WHERE mp.id_master_pokemon = $1`,
    [id_master_pokemon]
  )
  const mp = rows[0]
  if (!mp) return null

  const { rows: statsRows } = await query(
    `SELECT * FROM ${TMPS} WHERE id_master_pokemon = $1`, [id_master_pokemon]
  )
  const { rows: skills } = await query(
    `SELECT s.skill_id, s.skill_name, s.skill_related_ability, ms.pokemon_skill_pref, ms.pokemon_skill_expert
     FROM ${TMPSK} ms JOIN ${TSKILLS} s ON s.skill_id = ms.id_skill
     WHERE ms.id_master_pokemon = $1
     ORDER BY ms.id_master_pokemon_skills`,
    [id_master_pokemon]
  )
  const { rows: moves } = await query(
    `SELECT m.move_id, m.move_name, m.move_type, m.move_pp, m.move_time, m.move_range,
            m.move_duration, m.move_description, m.move_power_1, m.move_power_2, m.move_power_3,
            m.move_higher_levels, m.move_optional_rules, m.move_has_damage,
            m.move_damage_level_1, m.move_damage_level_5, m.move_damage_level_10, m.move_damage_level_17,
            m.move_damage_modifier, m.move_damage_type, m.move_attack_scope,
            m.move_save_attribute, m.move_save_dc, m.move_is_concentration
     FROM ${TMPM} pm JOIN ${TMOVES} m ON m.move_id = pm.master_pokemon_moves_move_id
     WHERE pm.master_pokemon_moves_master_pokemon_id = $1
     ORDER BY pm.master_pokemon_moves_id`,
    [id_master_pokemon]
  )
  const { rows: pasivas } = await query(
    `SELECT a.ability_id, a.ability_name, a.ability_description
     FROM ${TMPP} pv JOIN ${TABIL} a ON a.ability_id = pv.id_abilitie
     WHERE pv.id_master_pokemon = $1
     ORDER BY pv.id_master_pokemon_pasiva_id`,
    [id_master_pokemon]
  )
  const { rows: feats } = await query(
    `SELECT mf.master_pokemon_feat_id, mf.feat_id, mf.personaje_feat_is_available AS is_available,
            f.feat_name, f.feat_type, f.feat_prerequisite, f.feat_benefits, f.feat_notes,
            f.feat_ability_score_increase, f.feat_is_repeatable,
            COALESCE((
              SELECT json_agg(json_build_object(
                'type',  b.master_pokemon_feat_bonus_type,
                'llave', b.master_pokemon_feat_bonus_llave,
                'value', b.master_pokemon_feat_bonus_value
              ) ORDER BY b.master_pokemon_feat_bonus_id)
              FROM ${TMPFB} b
              WHERE b.master_pokemon_feat_bonus_master_pokemon_feat_id = mf.master_pokemon_feat_id
            ), '[]') AS bonos
     FROM ${TMPF} mf JOIN ${TFEATS} f ON f.feat_id = mf.feat_id
     WHERE mf.id_master_pokemon = $1
     ORDER BY mf.master_pokemon_feat_id`,
    [id_master_pokemon]
  )
  // Experiencia para el siguiente nivel (null si es nivel máximo)
  const { rows: expRows } = await query(
    `SELECT pokemon_experience_needed e FROM ${TEXP} WHERE pokemon_level = $1`,
    [(Number(mp.pokemon_level) || 1) + 1]
  )
  const exp_next = expRows.length ? Number(expRows[0].e) : null
  return { ...fixMedia(mp), stats: statsRows[0] || null, skills, moves, pasivas, feats, exp_next }
}

// Actualiza campos de combate de un Pokémon del master (HP actual / exhaust / dsts / dstf)
const updatePokemonCombate = async (id_master_pokemon, { current_hp, exhaust_lvl, dsts, dstf }) => {
  const sets = [], params = []
  const add = (col, val) => { if (val !== undefined && val !== null) { params.push(val); sets.push(`${col} = $${params.length}`) } }
  add('pokemon_current_hp', current_hp)
  add('personaje_pokemon_exahust_lvl', exhaust_lvl)
  add('personaje_pokemon_dsts', dsts)
  add('personaje_pokemon_dstf', dstf)
  if (!sets.length) return null
  params.push(id_master_pokemon)
  const { rows } = await query(
    `UPDATE ${TMP} SET ${sets.join(', ')} WHERE id_master_pokemon = $${params.length} RETURNING *`, params
  )
  return rows[0] || null
}

// Marca/desmarca un Pokémon del master como "en el cinturón". Máximo 6.
const setPokemonEnEquipo = async (id_master, id_master_pokemon, enEquipo) => {
  if (enEquipo) {
    const { rows } = await query(
      `SELECT COUNT(*)::int AS c FROM ${TMP} WHERE id_master = $1 AND pokemon_en_equipo = true`,
      [id_master]
    )
    if (rows[0].c >= 6) return { full: true }
  }
  // Al sacar del cinturón, también deja de estar invocado
  const extra = enEquipo ? '' : ', personaje_pokemon_is_in_game = false'
  const { rows } = await query(
    `UPDATE ${TMP} SET pokemon_en_equipo = $1${extra}
     WHERE id_master_pokemon = $2 AND id_master = $3
     RETURNING *`,
    [enEquipo, id_master_pokemon, id_master]
  )
  return rows[0] || null
}

// Marca (o desmarca) el Pokémon invocado. Solo uno puede estar en juego a la vez.
// Ranger nv 9 (Partners) suma la WIS solo contra salvajes: lo marca el DM
const setPokemonSalvaje = async (id_master, id_master_pokemon, salvaje) => {
  const { rows } = await query(
    `UPDATE ${TMP} SET pokemon_salvaje = $1
      WHERE id_master_pokemon = $2 AND id_master = $3
      RETURNING id_master_pokemon, pokemon_salvaje`,
    [!!salvaje, id_master_pokemon, id_master])
  return rows[0] || null
}

const setPokemonEnJuego = async (id_master, id_master_pokemon, enJuego) => {
  return transaction(async (client) => {
    if (enJuego) {
      await client.query(
        `UPDATE ${TMP} SET personaje_pokemon_is_in_game = false
         WHERE id_master = $1 AND personaje_pokemon_is_in_game = true`,
        [id_master]
      )
    }
    const { rows } = await client.query(
      `UPDATE ${TMP} SET personaje_pokemon_is_in_game = $1
       WHERE id_master_pokemon = $2 AND id_master = $3
       RETURNING *`,
      [enJuego, id_master_pokemon, id_master]
    )
    return rows[0] || null
  })
}

// Agrega un Pokémon (especie de la pokédex) al master, con stats, skills, movimientos y pasiva.
// Tamaño de la línea evolutiva (1/2/3+) = tamaño del componente conexo en la tabla evolution.
const evolutionLine = async (id_pokemon) => {
  const { rows } = await query(`SELECT evolution_from_pokemon_id f, evolution_to_pokemon_id t FROM ${TEVO}`)
  const adj = new Map()
  const link = (a, b) => { if (a == null || b == null) return; if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b) }
  for (const e of rows) { link(e.f, e.t); link(e.t, e.f) }
  const seen = new Set([id_pokemon]); const stack = [id_pokemon]
  while (stack.length) { const cur = stack.pop(); for (const n of (adj.get(cur) || [])) if (!seen.has(n)) { seen.add(n); stack.push(n) } }
  return Math.min(seen.size, 3)
}

// Calcula los valores por defecto de un Pokémon del master según el nivel elegido:
// stats entrenados (ASI + Peak Power), proficiencia, tiradas de HP, experiencia y
// movimientos por defecto (4 al azar del pool ampliado por "New Moves").
// Valor por defecto REAL de master_pokemon.pokemon_tag, leído del esquema.
// Así el formulario y el INSERT usan el mismo valor que la base, en vez de un
// literal repetido en tres sitios que se desincroniza al cambiar el DEFAULT.
// Se cachea: el esquema no cambia en caliente.
let _tagDefault = null
const tagPorDefecto = async () => {
  if (_tagDefault !== null) return _tagDefault
  const { rows } = await query(
    `SELECT column_default FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = 'master_pokemon' AND column_name = 'pokemon_tag'`,
    [SCHEMA])
  // column_default llega como "'created'::text"
  const m = /^'(.*)'::/.exec(rows[0]?.column_default || '')
  _tagDefault = m ? m[1] : 'created'
  return _tagDefault
}

const levelPreview = async (id_pokemon, levelRaw) => {
  const { rows: pkRows } = await query(`SELECT * FROM ${TPOKEDEX} WHERE pokemon_id = $1`, [id_pokemon])
  const pk = pkRows[0]
  if (!pk) return null
  const minLevel = Number(pk.pokemon_min_level) || 1
  const level = Math.max(minLevel, Math.min(20, Number(levelRaw) || minLevel))

  const { rows: lvls } = await query(`SELECT * FROM ${TLEVELS} WHERE pokemon_level <= $1 ORDER BY pokemon_level`, [level])
  const byLevel = new Map(lvls.map(l => [l.pokemon_level, l]))
  const proficiency = Number(byLevel.get(level)?.pokemon_level_proficiency_bonus) || 2

  // Stats base de la pokédex (se entrenan a medida que se aplican los niveles)
  const stats = Object.fromEntries(STAT_KEYS.map(k => [k, Number(pk[`pokemon_${k}`]) || 0]))
  const line = await evolutionLine(id_pokemon)
  const trainPts = line === 1 ? 4 : line === 2 ? 3 : 2

  // Pool de movimientos: inicia con los de nivel 1 + los de cada "New Moves" alcanzado
  const poolNames = splitList(pk.pokemon_moves_start)

  // Aplica los bonos nivel por nivel, en orden (2 → nivel elegido)
  for (let L = 2; L <= level; L++) {
    const row = byLevel.get(L)
    if (!row) continue
    if (Number(row.pokemon_level_grants_new_moves) === 1 && NEW_MOVE_COL[L]) {
      poolNames.push(...splitList(pk[NEW_MOVE_COL[L]]))
    }
    if (Number(row.pokemon_level_grants_ability_score_improvement) === 1) {
      // Entrena trainPts puntos: cada uno al stat más alto < 20 (empates al azar)
      for (let p = 0; p < trainPts; p++) {
        const cand = STAT_KEYS.filter(k => stats[k] < 20)
        if (!cand.length) break
        const maxv = Math.max(...cand.map(k => stats[k]))
        const tied = cand.filter(k => stats[k] === maxv)
        stats[tied[Math.floor(Math.random() * tied.length)]] += 1
      }
    }
    if (Number(row.pokemon_level_grants_peak_power) === 1) {
      // +2 al stat máximo (aunque sea 20, sube hasta 22); empates al azar
      const maxv = Math.max(...STAT_KEYS.map(k => stats[k]))
      const tied = STAT_KEYS.filter(k => stats[k] === maxv)
      stats[tied[Math.floor(Math.random() * tied.length)]] += 2
    }
  }

  // HP: por cada nivel por encima del mínimo, tirada aleatoria entre 3 y 4
  let hpRolls = 0
  for (let L = minLevel + 1; L <= level; L++) hpRolls += randInt(3, 4)

  // Movimientos por defecto: 4 al azar del pool (sin Struggle)
  const uniqNames = [...new Set(poolNames.map(n => claveMove(n)).filter(Boolean))]
  let moveObjs = []
  if (uniqNames.length) {
    const { rows: mrows } = await query(
      `SELECT move_id, move_name, move_type FROM ${TMOVES} WHERE ${SQL_CLAVE_MOVE('move_name')} = ANY($1)`, [uniqNames])
    moveObjs = mrows.filter(m => m.move_id !== STRUGGLE_ID)
  }
  const defaultMoves = [...moveObjs].sort(() => Math.random() - 0.5).slice(0, 4)

  const { rows: exp } = await query(`SELECT pokemon_experience_needed e FROM ${TEXP} WHERE pokemon_level = $1`, [level])
  const experiencia = Number(exp[0]?.e) || 0

  return {
    level, min_level: minLevel, proficiency, stats,
    hp_base: Number(pk.pokemon_hit_points) || 0, hp_rolls: hpRolls,
    experiencia, evolution_line: line,
    default_moves: defaultMoves.map(m => ({ move_id: m.move_id, move_name: m.move_name, move_type: m.move_type })),
    pokemon_tag_default: await tagPorDefecto(),
  }
}

// `overrides` opcionales (usados por el creador del master): type_1, type_2 (ids),
// hp, stats {dex,str,...} (base) y skills [{ id_skill, pref, expert }]. Lo no provisto
// se deriva de la pokédex, igual que en la creación del jugador.
const addPokemon = async (id_master, { id_pokemon, apodo, genero, id_nature, id_bond, move_ids, is_shiny, id_abilitie, type_1, type_2, hp: hpOverride, stats: statsOverride, skills: skillsOverride, level: levelOverride, proficiency: profOverride, experiencia: expOverride, feats, pokemon_tag, held_item_id }) => {
  const { rows: pkRows } = await query(`SELECT * FROM ${TPOKEDEX} WHERE pokemon_id = $1`, [id_pokemon])
  const pk = pkRows[0]
  if (!pk) return null

  const id_nat = id_nature != null ? Number(id_nature) : null
  const natureAdj = await computeNatureAdj(id_nat)

  // Tipos del pokémon padre (por nombre en la pokédex) → id en pokemon_types
  const typeId = async (name) => {
    if (!name) return null
    const { rows } = await query(
      `SELECT pokemon_types_id FROM ${TPTYPES} WHERE lower(trim(pokemon_types_name)) = lower(trim($1))`, [name])
    return rows[0]?.pokemon_types_id ?? null
  }
  // Tipos: overrides del creador o los derivados de la pokédex
  const type1Id = type_1 !== undefined ? (type_1 != null ? Number(type_1) : null) : await typeId(pk.pokemon_type_1)
  const type2Id = type_2 !== undefined ? (type_2 != null ? Number(type_2) : null) : await typeId(pk.pokemon_type_2)

  const generoText = generoTextOf(genero)
  const hp = hpOverride != null ? Number(hpOverride) : (Number(pk.pokemon_hit_points) || 0)
  const level = levelOverride != null ? Number(levelOverride) : (Number(pk.pokemon_min_level) || 1)
  const proficiency = profOverride != null ? Number(profOverride) : 2
  const experiencia = expOverride != null ? Number(expOverride) : 0
  const hitDice = `1${pk.pokemon_hit_dice || ''}`
  const bond = id_bond ? Number(id_bond) : null
  const splitLower = s => (s || '').split(',').map(norm).filter(Boolean)
  const savingSet = new Set(splitLower(pk.pokemon_saving_throws))

  return transaction(async (client) => {
    // ── 1. master_pokemon ─────────────────────────────────────────
    const { rows: mpRows } = await client.query(
      `INSERT INTO ${TMP} (
         id_master, id_pokemon, pokemon_apodo, pokemon_hp, pokemon_current_hp,
         pokemon_en_equipo, pokemon_proficient, pokemon_initiative, pokemon_level,
         pokemon_hit_dice, pokemon_saving_throw_prof, pokemon_hit_dice_left,
         personaje_pokemon_ac, personaje_pokemon_nature, personaje_pokemon_stab, personaje_pokemon_bond,
         personaje_pokemon_speed1_name, personaje_pokemon_speed1_value,
         personaje_pokemon_speed2_name, personaje_pokemon_speed2_value,
         personaje_pokemon_speed3_name, personaje_pokemon_speed3_value,
         personaje_pokemon_speed4_name, personaje_pokemon_speed4_value,
         personaje_pokemon_genero, pokemon_is_shiny,
         pokemon_sense_1_name, pokemon_sense_1_value,
         pokemon_sense_2_name, pokemon_sense_2_value,
         personaje_pokemon_exahust_lvl, personaje_pokemon_dsts, personaje_pokemon_dstf,
         personaje_pokemon_type_1, personaje_pokemon_type_2, pokemon_experiencia,
         pokemon_tag, hit_dice_pool, personaje_pokemon_held_item
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39)
       RETURNING *`,
      [
        id_master, id_pokemon, apodo ?? pk.pokemon_name, hp, hp,
        true, proficiency, 3, level,
        // Los dados de golpe siguen al nivel con que se invoca: la reserva es el
        // total y ninguno llega gastado.
        hitDice, pk.pokemon_saving_throws ?? null, level,
        pk.pokemon_armor_class != null ? Number(pk.pokemon_armor_class) : null,
        id_nat, proficiency, bond, // el STAB siempre vale lo mismo que la proficiencia
        pk.pokemon_speed_1_name ?? null, pk.pokemon_speed_1_value ?? null,
        pk.pokemon_speed_2_name ?? null, pk.pokemon_speed_2_value ?? null,
        pk.pokemon_speed_3_name ?? null, pk.pokemon_speed_3_value ?? null,
        pk.pokemon_speed_4_name ?? null, pk.pokemon_speed_4_value ?? null,
        generoText, !!is_shiny,
        pk.pokemon_sense_1_name ?? null, pk.pokemon_sense_1_value ?? null,
        pk.pokemon_sense_2_name ?? null, pk.pokemon_sense_2_value ?? null,
        0, 0, 0,
        type1Id, type2Id, experiencia,
        // Etiqueta editable por el máster; en blanco cae al DEFAULT de la tabla
        (pokemon_tag ?? '').toString().trim() || await tagPorDefecto(),
        level, // hit_dice_pool: el total de dados que da el nivel
        held_item_id != null ? Number(held_item_id) : null,
      ]
    )
    const mp = mpRows[0]
    const id_mp = mp.id_master_pokemon

    // ── 2. master_pokemon_stats ──
    // Si el creador envía stats, ya traen la naturaleza incluida → bono 0 (no contar doble).
    // Si no, se usa la base de la pokédex + el bono de naturaleza.
    const base = k => (statsOverride && statsOverride[k] != null) ? Number(statsOverride[k]) : (Number(pk[`pokemon_${k}`]) || 0)
    const bonus = statsOverride ? { dex: 0, str: 0, con: 0, int: 0, wis: 0, cha: 0 } : natureAdj
    await client.query(
      `INSERT INTO ${TMPS} (
         id_master_pokemon,
         pokemon_dex, pokemon_str, pokemon_con, pokemon_int, pokemon_wis, pokemon_cha,
         pokemon_dex_bonus, pokemon_str_bonus, pokemon_con_bonus, pokemon_int_bonus, pokemon_wis_bonus, pokemon_cha_bonus,
         pokemon_stats_dex_prof, pokemon_stats_str_prof, pokemon_stats_con_prof,
         pokemon_stats_int_prof, pokemon_stats_wis_prof, pokemon_stats_cha_prof
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [
        id_mp,
        base('dex'), base('str'), base('con'), base('int'), base('wis'), base('cha'),
        bonus.dex, bonus.str, bonus.con, bonus.int, bonus.wis, bonus.cha,
        savingSet.has('dex'), savingSet.has('str'), savingSet.has('con'),
        savingSet.has('int'), savingSet.has('wis'), savingSet.has('cha'),
      ]
    )

    // ── 3. master_pokemon_skills (override del creador o proficiencias de la pokédex) ──
    const { rows: skills } = await client.query(`SELECT skill_id, skill_name FROM ${TSKILLS}`)
    // Mapa id_skill → {pref, expert} cuando el creador envía skills; si no, deriva de la pokédex
    const skillMap = Array.isArray(skillsOverride)
      ? new Map(skillsOverride.map(s => [Number(s.id_skill), { pref: !!s.pref, expert: !!s.expert }]))
      : null
    const profSet = new Set(splitLower(pk.pokemon_proficient_skills))
    for (const sk of skills) {
      // Con override, un skill ausente del mapa queda sin proficiencia (no cae a la pokédex)
      const ov = skillMap ? (skillMap.get(sk.skill_id) || { pref: false, expert: false }) : null
      const pref   = ov ? ov.pref   : profSet.has(norm(sk.skill_name))
      const expert = ov ? ov.expert : false
      await client.query(
        `INSERT INTO ${TMPSK} (id_master_pokemon, id_skill, pokemon_skill_pref, pokemon_skill_expert)
         VALUES ($1,$2,$3,$4)`,
        [id_mp, sk.skill_id, pref, expert]
      )
    }

    // ── 4. master_pokemon_moves ───────────────────────────────────
    const uniqMoves = [...new Set((move_ids || []).map(Number).filter(Boolean))]
    for (const mid of uniqMoves) {
      await client.query(
        `INSERT INTO ${TMPM} (master_pokemon_moves_move_id, master_pokemon_moves_master_pokemon_id)
         VALUES ($1,$2)`,
        [mid, id_mp]
      )
    }

    // ── 5. Pasiva (habilidad) seleccionada ────────────────────────
    if (id_abilitie) {
      await client.query(
        `INSERT INTO ${TMPP} (id_abilitie, id_master_pokemon) VALUES ($1, $2)`,
        [Number(id_abilitie), id_mp]
      )
    }

    // ── 6. Feats del Pokémon + sus bonos resueltos ────────────────
    for (const feat of (feats || [])) {
      if (!feat || !feat.feat_id) continue
      const { rows: fIns } = await client.query(
        `INSERT INTO ${TMPF} (id_master_pokemon, feat_id) VALUES ($1, $2)
         RETURNING master_pokemon_feat_id`,
        [id_mp, Number(feat.feat_id)]
      )
      const mfId = fIns[0].master_pokemon_feat_id
      for (const b of (feat.bonos || [])) {
        await client.query(
          `INSERT INTO ${TMPFB}
             (master_pokemon_feat_bonus_master_pokemon_feat_id,
              master_pokemon_feat_bonus_type, master_pokemon_feat_bonus_llave, master_pokemon_feat_bonus_value)
           VALUES ($1, $2, $3, $4)`,
          [mfId, b.type ?? null, b.llave ?? null, b.value ?? null]
        )
      }
    }

    return mp
  })
}

// Edita un Pokémon del master: reemplaza los campos editables (apodo, género, naturaleza,
// tipos, HP, stats base + bono de naturaleza, skills, movimientos y pasiva).
const updatePokemon = async (id_master, id_master_pokemon, data) => {
  const { apodo, genero, id_nature, type_1, type_2, hp, stats, skills, move_ids, id_abilitie, feats, held_item_id } = data
  const id_nat = id_nature != null ? Number(id_nature) : null
  const t1 = type_1 != null ? Number(type_1) : null
  const t2 = type_2 != null ? Number(type_2) : null
  const heldItemId = held_item_id != null ? Number(held_item_id) : null

  return transaction(async (client) => {
    const { rows } = await client.query(
      `SELECT 1 FROM ${TMP} WHERE id_master_pokemon = $1 AND id_master = $2`,
      [id_master_pokemon, id_master]
    )
    if (!rows.length) return null

    // master_pokemon: campos editables. El HP actual se recorta al nuevo máximo.
    await client.query(
      `UPDATE ${TMP} SET
         pokemon_apodo = $1, personaje_pokemon_genero = $2, personaje_pokemon_nature = $3,
         pokemon_hp = $4, pokemon_current_hp = LEAST(COALESCE(pokemon_current_hp, $4), $4),
         personaje_pokemon_type_1 = $5, personaje_pokemon_type_2 = $6, personaje_pokemon_held_item = $9
       WHERE id_master_pokemon = $7 AND id_master = $8`,
      [apodo ?? null, generoTextOf(genero), id_nat, Number(hp) || 0, t1, t2, id_master_pokemon, id_master, heldItemId]
    )

    // stats: los stats ya incluyen la naturaleza → bono 0
    if (stats) {
      const b = k => Number(stats[k]) || 0
      await client.query(
        `UPDATE ${TMPS} SET
           pokemon_dex = $1, pokemon_str = $2, pokemon_con = $3, pokemon_int = $4, pokemon_wis = $5, pokemon_cha = $6,
           pokemon_dex_bonus = 0, pokemon_str_bonus = 0, pokemon_con_bonus = 0,
           pokemon_int_bonus = 0, pokemon_wis_bonus = 0, pokemon_cha_bonus = 0
         WHERE id_master_pokemon = $7`,
        [b('dex'), b('str'), b('con'), b('int'), b('wis'), b('cha'),
         id_master_pokemon]
      )
    }

    // skills / movimientos / pasiva: se reemplazan por completo
    if (Array.isArray(skills)) {
      await client.query(`DELETE FROM ${TMPSK} WHERE id_master_pokemon = $1`, [id_master_pokemon])
      for (const s of skills) {
        await client.query(
          `INSERT INTO ${TMPSK} (id_master_pokemon, id_skill, pokemon_skill_pref, pokemon_skill_expert)
           VALUES ($1,$2,$3,$4)`,
          [id_master_pokemon, Number(s.id_skill), !!s.pref, !!s.expert]
        )
      }
    }
    if (Array.isArray(move_ids)) {
      await client.query(`DELETE FROM ${TMPM} WHERE master_pokemon_moves_master_pokemon_id = $1`, [id_master_pokemon])
      for (const mid of [...new Set(move_ids.map(Number).filter(Boolean))]) {
        await client.query(
          `INSERT INTO ${TMPM} (master_pokemon_moves_move_id, master_pokemon_moves_master_pokemon_id)
           VALUES ($1,$2)`,
          [mid, id_master_pokemon]
        )
      }
    }
    await client.query(`DELETE FROM ${TMPP} WHERE id_master_pokemon = $1`, [id_master_pokemon])
    if (id_abilitie) {
      await client.query(`INSERT INTO ${TMPP} (id_abilitie, id_master_pokemon) VALUES ($1,$2)`, [Number(id_abilitie), id_master_pokemon])
    }

    // feats: se reemplazan por completo (sus bonos caen por cascada)
    if (Array.isArray(feats)) {
      await client.query(`DELETE FROM ${TMPF} WHERE id_master_pokemon = $1`, [id_master_pokemon])
      for (const feat of feats) {
        if (!feat || !feat.feat_id) continue
        const { rows: fIns } = await client.query(
          `INSERT INTO ${TMPF} (id_master_pokemon, feat_id) VALUES ($1, $2) RETURNING master_pokemon_feat_id`,
          [id_master_pokemon, Number(feat.feat_id)])
        const mfId = fIns[0].master_pokemon_feat_id
        for (const b of (feat.bonos || [])) {
          await client.query(
            `INSERT INTO ${TMPFB}
               (master_pokemon_feat_bonus_master_pokemon_feat_id,
                master_pokemon_feat_bonus_type, master_pokemon_feat_bonus_llave, master_pokemon_feat_bonus_value)
             VALUES ($1, $2, $3, $4)`,
            [mfId, b.type ?? null, b.llave ?? null, b.value ?? null])
        }
      }
    }

    const { rows: out } = await client.query(`SELECT * FROM ${TMP} WHERE id_master_pokemon = $1`, [id_master_pokemon])
    return out[0]
  })
}

// Elimina un Pokémon del master (y sus filas hijas). La pasiva no tiene ON DELETE
// CASCADE, así que se borra manualmente; stats/skills/moves caen por cascada.
const removePokemon = async (id_master, id_master_pokemon) => {
  return transaction(async (client) => {
    const { rows } = await client.query(
      `SELECT 1 FROM ${TMP} WHERE id_master_pokemon = $1 AND id_master = $2`,
      [id_master_pokemon, id_master]
    )
    if (!rows.length) return false
    await client.query(`DELETE FROM ${TMPP} WHERE id_master_pokemon = $1`, [id_master_pokemon])
    await client.query(
      `DELETE FROM ${TMP} WHERE id_master_pokemon = $1 AND id_master = $2`,
      [id_master_pokemon, id_master]
    )
    return true
  })
}

// ── Transferencia de un Pokémon del master a un entrenador (atraparlo) ───────
// master_pokemon y personaje_pokemon tienen las mismas columnas salvo las dos
// primeras (id propio y dueño), así que la copia se hace columna a columna.
// Se listan de forma explícita: si el esquema cambia, falla de inmediato en vez
// de copiar datos a ciegas.
const TRANSFER_COLS = [
  'id_pokemon', 'pokemon_apodo', 'pokemon_hp', 'pokemon_current_hp',
  'pokemon_proficient', 'pokemon_initiative', 'pokemon_level', 'pokemon_hit_dice',
  'pokemon_saving_throw_prof', 'pokemon_hit_dice_left', 'personaje_pokemon_ac',
  'personaje_pokemon_nature', 'personaje_pokemon_stab', 'personaje_pokemon_bond',
  'personaje_pokemon_speed1_name', 'personaje_pokemon_speed1_value',
  'personaje_pokemon_speed2_name', 'personaje_pokemon_speed2_value',
  'personaje_pokemon_speed3_name', 'personaje_pokemon_speed3_value',
  'personaje_pokemon_speed4_name', 'personaje_pokemon_speed4_value',
  'personaje_pokemon_genero', 'pokemon_is_shiny',
  'pokemon_sense_1_name', 'pokemon_sense_1_value',
  'pokemon_sense_2_name', 'pokemon_sense_2_value',
  'personaje_pokemon_exahust_lvl', 'personaje_pokemon_dsts', 'personaje_pokemon_dstf',
  'personaje_pokemon_type_1', 'personaje_pokemon_type_2', 'pokemon_experiencia',
  // La etiqueta viaja con el Pokémon: uno entregado por el máster conserva la
  // suya y no queda como 'starter', que es el default de personaje_pokemon.
  'pokemon_tag',
  // La reserva de dados también: el Pokémon llega con los que le quedaban.
  'hit_dice_pool',
]

const TPP    = `"${SCHEMA}"."personaje_pokemon"`
const TPPS   = `"${SCHEMA}"."pokemon_stats"`
const TPPSK  = `"${SCHEMA}"."pokemon_skills"`
const TPPM   = `"${SCHEMA}"."personaje_pokemon_moves"`
const TPPP   = `"${SCHEMA}"."personaje_pokemon_pasiva"`
const TPPF   = `"${SCHEMA}"."personaje_pokemon_feat"`
const TPPFB  = `"${SCHEMA}"."personaje_pokemon_feat_bonus"`
const TPERS  = `"${SCHEMA}"."personaje"`
const TPPHI  = `"${SCHEMA}"."personaje_pokemon_held_item"`

const transferToPersonaje = (id_master, id_master_pokemon, id_personaje) =>
  transaction(client => transferirConCliente(client, id_master, id_master_pokemon, id_personaje))

/**
 * La transferencia en sí, sobre un cliente de transacción ya abierto. Vive
 * aparte porque la captura automática (captura.service.js) la necesita dentro
 * de SU transacción: descontar la pokébola y pasar el Pokémon tienen que
 * confirmarse o deshacerse juntos.
 */
const transferirConCliente = async (client, id_master, id_master_pokemon, id_personaje) => {
  const { rows: mp } = await client.query(
    `SELECT mp.*, pk.pokemon_name FROM ${TMP} mp
     JOIN ${TPOKEDEX} pk ON pk.pokemon_id = mp.id_pokemon
     WHERE mp.id_master_pokemon = $1 AND mp.id_master = $2`,
    [id_master_pokemon, id_master])
  if (!mp.length) return { error: 'notfound' }
  const origen = mp[0]

  const { rows: per } = await client.query(
    `SELECT nombre_personaje FROM ${TPERS} WHERE id_personaje = $1`, [id_personaje])
  if (!per.length) return { error: 'personajenotfound' }

  // ── 1. El Pokémon. Va al cinturón si quedan ranuras libres (personaje_pokeslots);
  //       si está lleno cae en la femputadora. Nunca llega invocado, para no chocar
  //       con el que el trainer tenga en juego.
  const { rows: slotRows } = await client.query(
    `SELECT personaje_pokeslots FROM ${TPERS} WHERE id_personaje = $1`, [id_personaje])
  const slots = Number(slotRows[0]?.personaje_pokeslots)
  const maxSlots = Number.isFinite(slots) && slots >= 0 ? slots : 3
  const { rows: cntRows } = await client.query(
    `SELECT COUNT(*)::int AS c FROM ${TPP} WHERE id_personaje = $1 AND pokemon_en_equipo = true`, [id_personaje])
  const alCinturon = cntRows[0].c < maxSlots

  const cols = TRANSFER_COLS.join(', ')
  const refs = TRANSFER_COLS.map(c => `o.${c}`).join(', ')
  const { rows: ins } = await client.query(
    // El aporte a los pokelvls lo decide pokemon_tag, que viaja en ${cols}:
    // lo que crea el máster llega como 'created' y queda topado al nivel del
    // entrenador.
    `INSERT INTO ${TPP} (id_personaje, pokemon_en_equipo, personaje_pokemon_is_in_game, pokemon_needs_rename, ${cols})
     SELECT $2, $3, false, true, ${refs} FROM ${TMP} o WHERE o.id_master_pokemon = $1
     RETURNING id_personaje_pokemon`,
    [id_master_pokemon, id_personaje, alCinturon])
  const nuevoId = ins[0].id_personaje_pokemon

  // ── 2. Stats
  await client.query(
    `INSERT INTO ${TPPS} (id_personaje_pokemon, pokemon_dex, pokemon_str, pokemon_con,
       pokemon_int, pokemon_wis, pokemon_cha, pokemon_dex_bonus, pokemon_str_bonus,
       pokemon_con_bonus, pokemon_int_bonus, pokemon_wis_bonus, pokemon_cha_bonus,
       pokemon_stats_prof, pokemon_stats_dex_prof, pokemon_stats_int_prof,
       pokemon_stats_str_prof, pokemon_stats_cha_prof, pokemon_stats_wis_prof, pokemon_stats_con_prof)
     SELECT $2, s.pokemon_dex, s.pokemon_str, s.pokemon_con, s.pokemon_int, s.pokemon_wis,
            s.pokemon_cha, s.pokemon_dex_bonus, s.pokemon_str_bonus, s.pokemon_con_bonus,
            s.pokemon_int_bonus, s.pokemon_wis_bonus, s.pokemon_cha_bonus,
            s.pokemon_stats_prof, s.pokemon_stats_dex_prof, s.pokemon_stats_int_prof,
            s.pokemon_stats_str_prof, s.pokemon_stats_cha_prof, s.pokemon_stats_wis_prof, s.pokemon_stats_con_prof
     FROM ${TMPS} s WHERE s.id_master_pokemon = $1`,
    [id_master_pokemon, nuevoId])

  // ── 3. Skills
  await client.query(
    `INSERT INTO ${TPPSK} (id_personaje_pokemon, id_skill, pokemon_skill_pref, pokemon_skill_expert)
     SELECT $2, k.id_skill, k.pokemon_skill_pref, k.pokemon_skill_expert
     FROM ${TMPSK} k WHERE k.id_master_pokemon = $1`,
    [id_master_pokemon, nuevoId])

  // ── 4. Movimientos. master_pokemon_moves no lleva PP -el máster no lo
  //       necesita, sus Pokémon no gastan PP en su panel-, así que el PP se
  //       trae del catálogo, igual que al crear un Pokémon o al reescribir su
  //       moveset en una subida de nivel. Sin esto quedaban en 0, que el
  //       juego lee como "PP ilimitado" para cualquier movimiento.
  await client.query(
    `INSERT INTO ${TPPM} (personaje_pokemon_moves_personaje_pokemon_id, personaje_pokemon_moves_move_id,
                          personaje_pokemon_moves_current_pp, personaje_pokemon_moves_max_pp)
     SELECT $2, m.master_pokemon_moves_move_id, COALESCE(mv.move_pp, 0), COALESCE(mv.move_pp, 0)
     FROM ${TMPM} m
     JOIN ${TMOVES} mv ON mv.move_id = m.master_pokemon_moves_move_id
     WHERE m.master_pokemon_moves_master_pokemon_id = $1`,
    [id_master_pokemon, nuevoId])

  // ── 5. Pasivas
  await client.query(
    `INSERT INTO ${TPPP} (id_personaje_pokemon, id_abilitie)
     SELECT $2, p.id_abilitie FROM ${TMPP} p WHERE p.id_master_pokemon = $1`,
    [id_master_pokemon, nuevoId])

  // ── 6. Feats con sus bonos: hay que ir uno a uno para reenlazar los bonos al feat nuevo
  const { rows: feats } = await client.query(
    `SELECT master_pokemon_feat_id, feat_id, personaje_feat_is_available
     FROM ${TMPF} WHERE id_master_pokemon = $1 ORDER BY master_pokemon_feat_id`,
    [id_master_pokemon])
  for (const f of feats) {
    const { rows: nf } = await client.query(
      `INSERT INTO ${TPPF} (id_trainer_pokemon, feat_id, personaje_feat_is_available)
       VALUES ($1, $2, $3) RETURNING personaje_pokemon_feat_id`,
      [nuevoId, f.feat_id, f.personaje_feat_is_available])
    await client.query(
      `INSERT INTO ${TPPFB} (personaje_pokemon_feat_bonus_personaje_pokemon_feat_id,
         personaje_pokemon_feat_bonus_type, personaje_pokemon_feat_bonus_llave,
         personaje_pokemon_feat_bonus_value, personaje_pokemon_feat_bonus_is_available)
       SELECT $2, b.master_pokemon_feat_bonus_type, b.master_pokemon_feat_bonus_llave,
              b.master_pokemon_feat_bonus_value, b.master_pokemon_feat_bonus_is_available
       FROM ${TMPFB} b WHERE b.master_pokemon_feat_bonus_master_pokemon_feat_id = $1`,
      [f.master_pokemon_feat_id, nf[0].personaje_pokemon_feat_id])
  }

  // ── 7. Held item: no es una columna de personaje_pokemon, sino una fila en
  //       su propia tabla (el Pokémon ya entrenado puede llevar varios, con
  //       feats como Ambidextrous), así que se le crea la primera fila.
  if (origen.personaje_pokemon_held_item != null) {
    await client.query(
      `INSERT INTO ${TPPHI} (personaje_pokemon_held_item_id_pokemon, personaje_pokemon_held_item_id_item)
       VALUES ($1, $2)`,
      [nuevoId, origen.personaje_pokemon_held_item])
  }

  // ── 8. Borrar del master. Las pasivas no tienen ON DELETE CASCADE, van aparte;
  //       feats, bonos, moves, skills y stats caen solos con el registro padre.
  await client.query(`DELETE FROM ${TMPP} WHERE id_master_pokemon = $1`, [id_master_pokemon])
  await client.query(`DELETE FROM ${TMP} WHERE id_master_pokemon = $1`, [id_master_pokemon])

  // El Pokémon que acaba de recibir cuenta para sus pokelvls
  const nivel = await recalcularSeguro(id_personaje, (t, p) => client.query(t, p))

  return {
    ok: true,
    id_personaje_pokemon: nuevoId,
    pokemon_name: origen.pokemon_name,
    pokemon_apodo: origen.pokemon_apodo,
    nombre_personaje: per[0].nombre_personaje,
    en_equipo: alCinturon, // false = el cinturón estaba lleno y fue a la femputadora
    nivel_entrenador: nivel,
  }
}

module.exports = {
  findPokemon, findPokemonDetail, updatePokemonCombate, levelPreview, tagPorDefecto,
  setPokemonEnEquipo, setPokemonEnJuego, setPokemonSalvaje, addPokemon, updatePokemon, removePokemon,
  transferToPersonaje, transferirConCliente,
}
