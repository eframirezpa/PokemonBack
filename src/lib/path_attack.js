// Bonos de ataque y de daño que otorga la ruta del entrenador
// (path_bonus_type = 'attack_bonus' o 'damage_bonus').
//
// A diferencia del resto de bonos de ruta, estos NO se guardan en
// personaje_path_bonus: se leen del catálogo cada vez, filtrando por la ruta del
// personaje y por los niveles que ya alcanzó. Un valor guardado se quedaría
// viejo en cuanto sube de nivel y le entra el bono del siguiente rasgo.
//
// El TARGET decide a quién le toca:
//
//   'trainer'      → al entrenador
//   'all_pokemon'  → a todos sus Pokémon
//
//   'specialized_type_pokemon' → a los Pokémon de un tipo en el que el
//                    entrenador está especializado (Type Master nv 5). Solo se
//                    resuelve cuando se pide para un Pokémon concreto (idpp).
//
// 'hatched_pokemon' depende de algo que la aplicación no lleva (los huevos),
// así que no suma. Sumarlo a ciegas daría un número que en mesa habría que
// corregir a mano, que es peor que no darlo.
const { query, SCHEMA } = require('../config/db')
const { esEspecializado } = require('./type_master')

// Solo estos dos se pueden resolver con certeza
const TARGETS = { trainer: ['trainer'], pokemon: ['all_pokemon'] }

// El valor viene como texto y con signo: '+1', '-1', '2'
const num = (v) => Number.parseInt(String(v ?? '').replace(/\s/g, ''), 10) || 0

// Tipos de bono que se resuelven aquí: el +1 de Ace Trainer es a ataque Y daño
const TIPOS = ['attack_bonus', 'damage_bonus']

/**
 * El bono que la ruta le da a quien se pida, para las tiradas de ataque o de daño.
 *
 * @param destino 'trainer' o 'pokemon'
 * @param tipo    'attack_bonus' o 'damage_bonus'
 * @param idpp    el Pokémon, para los bonos que dependen de su tipo
 * @returns { total, detalle: [{ nivel, nombre, valor }] }
 */
const bonoDeRuta = async (id_personaje, destino, tipo, { run = query, idpp = null } = {}) => {
  let targets = TARGETS[destino]
  if (!targets || !TIPOS.includes(tipo) || id_personaje == null) return { total: 0, detalle: [] }
  if (destino === 'pokemon' && idpp != null && await esEspecializado(id_personaje, idpp, run)) {
    targets = [...targets, 'specialized_type_pokemon']
  }

  const { rows } = await run(
    `SELECT pb.path_bonus_level AS nivel,
            pb.path_bonus_feature_name AS nombre,
            pb.path_bonus_value AS valor
       FROM "${SCHEMA}"."personaje" p
       JOIN "${SCHEMA}"."path_bonus" pb ON pb.path_id = p.personaje_path
      WHERE p.id_personaje = $1
        AND lower(pb.path_bonus_type) = $3
        AND lower(pb.path_bonus_target) = ANY($2)
        AND pb.path_bonus_level <= COALESCE(p.personaje_level, 0)
      ORDER BY pb.path_bonus_level, pb.path_bonus_id`,
    [id_personaje, targets, tipo])

  const detalle = rows.map(r => ({ nivel: Number(r.nivel), nombre: r.nombre, valor: num(r.valor) }))
  return { total: detalle.reduce((s, d) => s + d.valor, 0), detalle }
}

const ataqueDeRuta = (id_personaje, destino, opts) => bonoDeRuta(id_personaje, destino, 'attack_bonus', opts)
const danoDeRuta   = (id_personaje, destino, opts) => bonoDeRuta(id_personaje, destino, 'damage_bonus', opts)

module.exports = { ataqueDeRuta, danoDeRuta, bonoDeRuta }
