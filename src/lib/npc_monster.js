// Reglas de las plantillas de NPC (tabla npc_monster): qué niveles cubre cada
// una, cómo se tira su vida y cómo se traduce lo que trae en texto ("Stealth
// +9") a la ficha normalizada del NPC (competente / experto / ajuste).
//
// Todo son funciones puras: la base de datos la toca master_npc.service.

const STATS = ['str', 'dex', 'con', 'int', 'wis', 'cha']

const modDe = (puntuacion) => Math.floor(((Number(puntuacion) || 0) - 10) / 2)
const dadoAlAzar = (caras) => Math.floor(Math.random() * caras) + 1

/**
 * Niveles que cubre la plantilla. Van en su identificador ("bandit-lv-5-10"),
 * que es estable; el nombre visible lleva un guion largo y puede cambiar.
 * Sin rango reconocible vale para cualquier nivel.
 */
const rangoDeNivel = (monster) => {
  const r = /lv-(\d+)-(\d+)$/i.exec(String(monster?.npc_monster_name_id || '').trim())
  if (!r) return { min: 1, max: 20 }
  const a = Number(r[1]), b = Number(r[2])
  return { min: Math.min(a, b), max: Math.max(a, b) }
}

/**
 * "8d8 + (2 × Level)" → { dados: 8, caras: 8, porNivel: 2, fijo: 0 }.
 * También acepta "8d8", "8d8 + 4" y un número suelto ("45"). null si no se entiende.
 */
const formulaVida = (texto) => {
  const t = String(texto || '').trim()
  let r = /^(\d+)\s*d\s*(\d+)(.*)$/i.exec(t)
  if (r) {
    const resto = r[3]
    const nivel = /\+\s*\(?\s*(\d+)\s*[×x*]\s*level\s*\)?/i.exec(resto)
    const fijo = nivel ? null : /^\s*\+\s*(\d+)\s*$/.exec(resto)
    if (resto.trim() && !nivel && !fijo) return null
    return { dados: Number(r[1]), caras: Number(r[2]), porNivel: nivel ? Number(nivel[1]) : 0, fijo: fijo ? Number(fijo[1]) : 0 }
  }
  r = /^(\d+)$/.exec(t)
  if (r) return { dados: 0, caras: 0, porNivel: 0, fijo: Number(r[1]) }
  return null
}

/**
 * Vida de un NPC recién creado: los dados de su plantilla más lo que suma por
 * nivel. Se tira en el servidor para que no dependa del navegador; el DM puede
 * editarla después. null si la fórmula de la plantilla no se entiende.
 */
const vidaDeNivel = (monster, nivel, dado = dadoAlAzar) => {
  const f = formulaVida(monster?.npc_monster_hit_points)
  if (!f) return null
  let hp = f.fijo + f.porNivel * (Math.floor(Number(nivel)) || 0)
  for (let i = 0; i < f.dados; i++) hp += dado(f.caras)
  return hp
}

/** Entre qué valores puede salir esa vida (para avisar al DM si escribe otra cosa) */
const rangoDeVida = (monster, nivel) => {
  const f = formulaVida(monster?.npc_monster_hit_points)
  if (!f) return null
  const base = f.fijo + f.porNivel * (Math.floor(Number(nivel)) || 0)
  return { min: base + f.dados, max: base + f.dados * f.caras }
}

/**
 * "Stealth +9" con su stat y la proficiencia de la plantilla → si es
 * competente (mod + prof), experto (mod + 2·prof) y lo que sobre como ajuste.
 */
const leerSkill = (texto, catalogo, monster) => {
  const r = /^\s*(.+?)\s*([+-]\d+)\s*$/.exec(String(texto || ''))
  if (!r) return null
  const skill = (catalogo || []).find(s => String(s.skill_name || '').toLowerCase() === r[1].trim().toLowerCase())
  if (!skill) return null
  const stat = String(skill.skill_related_ability || '').toLowerCase()
  const mod = modDe(monster[`npc_monster_${stat}`])
  const prof = Number(monster.npc_monster_proficiency_bonus) || 0
  const resto = Number(r[2]) - mod
  const veces = prof > 0 && resto >= 2 * prof ? 2 : prof > 0 && resto >= prof ? 1 : 0
  return { id_skill: skill.skill_id, pref: veces >= 1, expert: veces >= 2, bonus: resto - prof * veces }
}

/**
 * La ficha que propone una plantilla: lo que después se guarda en master_npc,
 * master_npc_stats y master_npc_skill. La vida va aparte porque depende del nivel.
 */
const fichaDePlantilla = (monster, catalogoSkills = []) => {
  const stats = {}, saves = {}
  for (const k of STATS) {
    stats[k] = Number(monster[`npc_monster_${k}`]) || 10
    // Competente en la salvación si la plantilla le da más que el modificador pelado
    saves[k] = Number(monster[`npc_monster_${k}_save`]) > modDe(stats[k])
  }
  const skills = []
  for (let i = 1; i <= 8; i++) {
    const s = leerSkill(monster[`npc_monster_skill_${i}`], catalogoSkills, monster)
    if (s && !skills.some(x => x.id_skill === s.id_skill)) skills.push(s)
  }
  return {
    ac:         Number(monster.npc_monster_armor_class) || 10,
    prof:       Number(monster.npc_monster_proficiency_bonus) || 0,
    initiative: Number(monster.npc_monster_initiative_bonus) || 0,
    speed:      Number(monster.npc_monster_walk_speed_ft) || 0,
    stats, saves, skills,
  }
}

module.exports = { STATS, modDe, rangoDeNivel, formulaVida, vidaDeNivel, rangoDeVida, leerSkill, fichaDePlantilla }
