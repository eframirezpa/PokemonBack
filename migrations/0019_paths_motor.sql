-- Tanda de Paths (plan aprobado el 2026-12-03): piezas de motor que hacen que
-- la aplicación aplique rasgos de ruta que hasta ahora solo existían en texto.
--
-- Todo es repetible: las columnas usan IF NOT EXISTS y las filas del catálogo
-- se insertan solo si no hay ya una con la misma ruta, nivel, tipo y llave.

-- ── Etapa 0a. Ace Trainer nv 2: "+1 bonus to their attack AND damage rolls" ──
-- El +1 al ataque ya estaba (attack_bonus). Falta el del daño, que lee
-- lib/path_attack.js con el tipo damage_bonus.
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, 2, 'ace-trainer', 'Ace Trainer',
       'damage_bonus', 'all_pokemon', 'damage', '+1',
       '+1 a las tiradas de daño de todos sus Pokémon'
  FROM "{{schema}}"."paths" p
 WHERE p.path_name_id = 'ace-trainer'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = 2
        AND lower(pb.path_bonus_type) = 'damage_bonus');

-- ── Etapa 0b. Hobbyist nv 15 (Multitalented): una skill distinta por Pokémon ──
-- La skill que se elige al confirmar el nivel 15 sigue siendo la de todos los
-- Pokémon (target all_pokemon), también los que se atrapen después. Ahora cada
-- Pokémon puede tener la suya: una fila con target 'pokemon' y el id del
-- Pokémon, que reemplaza a la general solo para él.
ALTER TABLE "{{schema}}"."personaje_path_bonus"
  ADD COLUMN IF NOT EXISTS personaje_path_bonus_pokemon_id integer
    REFERENCES "{{schema}}"."personaje_pokemon"(id_personaje_pokemon) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS personaje_path_bonus_pokemon_idx
  ON "{{schema}}"."personaje_path_bonus" (personaje_path_bonus_pokemon_id)
  WHERE personaje_path_bonus_pokemon_id IS NOT NULL;

-- ── Etapa 2. Type Master: los rasgos que dependen de la especialización ──
-- Se insertan con la misma guarda: ruta + nivel + tipo.
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, v.nivel, v.fid, v.fname, v.tipo, 'specialized_type_pokemon', v.llave, v.valor, v.notas
  FROM "{{schema}}"."paths" p
  CROSS JOIN (VALUES
    -- nv 5 Drawing: +2 al ataque (lo suma lib/path_attack.js)
    (5,  'drawing',   'Drawing',   'attack_bonus',    'attack',                     '+2',
         '+2 a las tiradas de ataque de los Pokémon de sus tipos especializados'),
    -- nv 9 Storing: resistencia a uno de sus tipos especializados, elegida una vez
    (9,  'storing',   'Storing',   'type_resistance', 'chosen_specialization_type', 'resistance',
         'Resistencia a uno de los tipos de sus especializaciones, elegido una vez y para siempre'),
    -- nv 15 Releasing: el STAB se suma a cualquier movimiento de daño
    (15, 'releasing', 'Releasing', 'stab_any_move',   'stab',                       'any_damaging_move',
         'El STAB se suma a cualquier movimiento de daño, aunque no sea de su tipo')
  ) AS v(nivel, fid, fname, tipo, llave, valor, notas)
 WHERE p.path_name_id = 'type-master'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = v.nivel
        AND lower(pb.path_bonus_type) = v.tipo);

-- ── Etapa 3. Guru nv 5 (Mind): la salvación de WIS ya estaba (saving_throw).
-- Falta la otra mitad: "when your Pokémon are confused and rolling on the
-- confusion table, they may roll twice and take the higher result".
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, 5, 'mind', 'Mind',
       'confusion_roll', 'all_pokemon', 'confusion_table', 'higher_of_two',
       'En la tabla de Confuso sus Pokémon tiran dos veces y usan la mayor'
  FROM "{{schema}}"."paths" p
 WHERE p.path_name_id = 'guru'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = 5
        AND lower(pb.path_bonus_type) = 'confusion_roll');

-- ── Etapa 4. Nurse: curación ──
--   nv 2  +WIS (mínimo 1) cada vez que cura a un Pokémon con un item o un rasgo
--   nv 5/9/15  la golosina del Pokéchef cura 2d4+2 → 3d10+6 → 4d12+10
--              (sus usos ya los cuenta la fila feature_uses del nv 5)
--   nv 9  Field Medic: prueba de Medicine DC 12 para quitar un estado no volátil
--   nv 15 Tip-top: ventaja en las salvaciones para no recibir estados
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value,
    path_bonus_uses_formula, path_bonus_uses_limit, path_bonus_notes)
SELECT p.path_id, v.nivel, v.fid, v.fname, v.tipo, v.target, v.llave, v.valor, v.formula, v.limite, v.notas
  FROM "{{schema}}"."paths" p
  CROSS JOIN (VALUES
    (2,  'nurse',        'Nurse',        'healing_bonus',      'pokemon',     'heal',            'wis_modifier', 'Wis modifier', 'minimum 1',
         'Al curar a un Pokémon con un item o un rasgo, recupera además su modificador de WIS (mínimo 1)'),
    (5,  'pokechef',     'Pokéchef',     'healing_dice',       'trainer',     'pokechef_treat',  '2d4+2',        NULL, NULL,
         'La golosina del Pokéchef cura 2d4+2'),
    (9,  'field-medic',  'Field Medic',  'healing_dice',       'trainer',     'pokechef_treat',  '3d10+6',       NULL, NULL,
         'La golosina del Pokéchef cura 3d10+6'),
    (9,  'field-medic',  'Field Medic',  'status_cure_check',  'pokemon',     'medicine',        '12',           NULL, NULL,
         'Como acción, prueba de Medicine DC 12 para quitar un estado no volátil a un Pokémon adyacente'),
    (15, 'tip-top',      'Tip-top',      'healing_dice',       'trainer',     'pokechef_treat',  '4d12+10',      NULL, NULL,
         'La golosina del Pokéchef cura 4d12+10'),
    (15, 'tip-top',      'Tip-top',      'status_save_advantage', 'all_pokemon', 'status',        'advantage',    NULL, NULL,
         'Sus Pokémon tienen ventaja en las salvaciones para no recibir estados negativos')
  ) AS v(nivel, fid, fname, tipo, target, llave, valor, formula, limite, notas)
 WHERE p.path_name_id = 'nurse'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = v.nivel
        AND lower(pb.path_bonus_type) = v.tipo);

-- ── Etapa 5. Feats de Pokémon que la ruta abarata (cuestan 1 punto de ASI y no 2)
-- La llave es el feat_name_id del feat. Lo lee lib/feat_costo.js.
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, v.nivel, v.fid, v.fname, 'feat_cost', 'all_pokemon', v.llave, '1', v.notas
  FROM "{{schema}}"."paths" p
  JOIN (VALUES
    ('poke-mentor', 5, 'retention', 'Retention', 'extra-move_p', 'El feat Extra Move cuesta 1 punto de ASI en vez de 2'),
    ('guru',        9, 'body',      'Body',      'tireless_p',   'El feat Tireless cuesta 1 punto de ASI en vez de 2')
  ) AS v(ruta, nivel, fid, fname, llave, notas) ON v.ruta = p.path_name_id
 WHERE NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = v.nivel
        AND lower(pb.path_bonus_type) = 'feat_cost');

-- ── Etapa 6. Lo automatizable que solo estaba en texto ──

-- Hobbyist nv 9 (Generalist): media proficiencia (redondeada abajo) en las
-- pruebas de skill sin proficiencia, para el entrenador y para sus Pokémon
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, 9, 'generalist', 'Generalist', 'half_proficiency', v.target, 'skill_check', 'half', v.notas
  FROM "{{schema}}"."paths" p
  CROSS JOIN (VALUES
    ('trainer',     'Media proficiencia en las pruebas de skill sin proficiencia'),
    ('all_pokemon', 'Sus Pokémon suman media proficiencia en las skills que no dominan')
  ) AS v(target, notas)
 WHERE p.path_name_id = 'hobbyist'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = 9
        AND lower(pb.path_bonus_type) = 'half_proficiency' AND lower(pb.path_bonus_target) = v.target);

-- Guru nv 9 (Body): sus Pokémon pueden tener dos de sus habilidades (no ocultas)
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, 9, 'body', 'Body', 'second_ability', 'all_pokemon', 'ability', '2',
       'Sus Pokémon pueden tener dos de sus habilidades, si la especie tiene dos'
  FROM "{{schema}}"."paths" p
 WHERE p.path_name_id = 'guru'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = 9
        AND lower(pb.path_bonus_type) = 'second_ability');

-- Researcher nv 9 (Evolution Expert): al evolucionar puede apartar 2 de los
-- puntos de stat para un feat (lo lee lib/feat_evolucion.js)
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, 9, 'evolution-expert', 'Evolution Expert', 'evolution_feat', 'pokemon', 'evolution_points', '2',
       'Al evolucionar, puede usar 2 de los puntos de la evolución en un feat'
  FROM "{{schema}}"."paths" p
 WHERE p.path_name_id = 'researcher'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = 9
        AND lower(pb.path_bonus_type) = 'evolution_feat');

-- Ranger nv 2: +10 a la velocidad al caminar, y trepar y nadar a la mitad de
-- ella. nv 5 (Capture Styler): +10 a la captura si le dio la vuelta completa.
-- Los lee lib/path_stats.js (velocidadesDeRuta, valorDeRuta).
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, v.nivel, v.fid, v.fname, v.tipo, 'trainer', v.llave, v.valor, v.notas
  FROM "{{schema}}"."paths" p
  CROSS JOIN (VALUES
    (2, 'ranger',         'Ranger',         'speed_bonus',   'walking',  '+10', '+10 a la velocidad al caminar'),
    (2, 'ranger',         'Ranger',         'speed_derived', 'climb_swim', 'half_walking', 'Trepa y nada a la mitad de su velocidad al caminar'),
    (5, 'capture-styler', 'Capture Styler', 'capture_bonus', 'capture',  '+10', '+10 a la captura si dio la vuelta completa al Pokémon')
  ) AS v(nivel, fid, fname, tipo, llave, valor, notas)
 WHERE p.path_name_id = 'ranger'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = v.nivel
        AND lower(pb.path_bonus_type) = v.tipo);

-- Ranger nv 9 (Partners): tras cada descanso largo elige un compañero, que
-- suma la WIS del entrenador a sus skills (lo lee lib/companero_ruta.js)
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value,
    path_bonus_uses_formula, path_bonus_notes)
SELECT p.path_id, 9, 'partners', 'Partners', 'partner', 'pokemon', 'skill_check', 'wis_modifier',
       'Wis modifier',
       'Su compañero del día suma su WIS a las skills y a los ataques contra Pokémon salvajes'
  FROM "{{schema}}"."paths" p
 WHERE p.path_name_id = 'ranger'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = 9
        AND lower(pb.path_bonus_type) = 'partner');

-- Poké Mentor nv 2: sus TM se pueden usar dos veces antes de romperse
-- (lo lee services/tm_uso.service.js)
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, 2, 'poke-mentor', 'Poké Mentor', 'tm_double_use', 'trainer', 'tm', '2',
       'Sus TM se pueden usar dos veces antes de romperse'
  FROM "{{schema}}"."paths" p
 WHERE p.path_name_id = 'poke-mentor'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = 2
        AND lower(pb.path_bonus_type) = 'tm_double_use');

-- Commander nv 5 (Follow Me): los Pokémon que atrapa llegan con +1 de vínculo,
-- hasta +2 (lo lee lib/bond_captura.js)
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, 5, 'follow-me', 'Follow Me', 'bond_on_capture', 'pokemon', 'bond_level', '+1',
       'Los Pokémon que atrapa llegan con +1 al nivel de vínculo (máximo +2)'
  FROM "{{schema}}"."paths" p
 WHERE p.path_name_id = 'commander'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = 5
        AND lower(pb.path_bonus_type) = 'bond_on_capture');

-- Pokémon Collector nv 9 (Disciplined Strikes): al dañar a un Pokémon lo
-- bastante para debilitarlo, puede dejarlo en 1 HP. Lo marca el jugador en la
-- ventana de daño y lo respeta el DM al resolver (ResolverAtaques.jsx).
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, 9, 'disciplined-strikes', 'Disciplined Strikes', 'nonlethal_option', 'all_pokemon', 'faint', '1_hp',
       'Al debilitar a un Pokémon con daño, puede dejarlo en 1 HP'
  FROM "{{schema}}"."paths" p
 WHERE p.path_name_id = 'pokemon-collector'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = 9
        AND lower(pb.path_bonus_type) = 'nonlethal_option');
