-- Decisiones del usuario del 2026-12-07 sobre los rasgos de ruta que faltaban.
-- Repetible: la columna usa IF NOT EXISTS y la fila del catálogo se inserta
-- solo si no hay ya una con la misma ruta, nivel y tipo.

-- ── Ranger nv 9 (Partners): +WIS al ataque contra Pokémon salvajes ──
-- La app no distinguía un salvaje de un Pokémon de un entrenador del DM. Lo
-- marca el DM en la tarjeta del campo; por defecto todos son salvajes, que es
-- como la mesa ya los nombra ("Apareció un Pokémon salvaje").
ALTER TABLE "{{schema}}"."master_pokemon"
  ADD COLUMN IF NOT EXISTS pokemon_salvaje boolean NOT NULL DEFAULT true;

-- ── Commander nv 5: "your Pokémon's Bond Level cannot be decreased by losing a battle" ──
-- La app no baja el vínculo sola: lo mueve el DM de a un escalón. Con este
-- rasgo se le quita la opción de bajarlo (lib/bond.js, opcionesDeBond).
INSERT INTO "{{schema}}"."path_bonus" (
    path_id, path_bonus_level, path_bonus_feature_name_id, path_bonus_feature_name,
    path_bonus_type, path_bonus_target, path_bonus_key, path_bonus_value, path_bonus_notes)
SELECT p.path_id, 5, 'follow-me', 'Follow Me',
       'bond_no_lower', 'pokemon', 'bond_level', '1',
       'El vínculo de sus Pokémon no baja'
  FROM "{{schema}}"."paths" p
 WHERE p.path_name_id = 'commander'
   AND NOT EXISTS (
     SELECT 1 FROM "{{schema}}"."path_bonus" pb
      WHERE pb.path_id = p.path_id AND pb.path_bonus_level = 5
        AND lower(pb.path_bonus_type) = 'bond_no_lower');
