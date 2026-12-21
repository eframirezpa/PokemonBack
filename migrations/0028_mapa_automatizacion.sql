-- Mapas de combate, etapa 6: automatización del movimiento.
--
-- mapa_dificil: terreno difícil, un bit por casilla (1 = cuesta el doble). NULL = ninguno.
-- token_mov_corrio: 1 si el token corrió (Dash) en el turno token_mov_turno:
--   ese turno se mueve el doble. En cualquier otro turno no cuenta.
ALTER TABLE "{{schema}}"."mapa" ADD COLUMN IF NOT EXISTS mapa_dificil text NULL;
ALTER TABLE "{{schema}}"."mapa_token" ADD COLUMN IF NOT EXISTS token_mov_corrio smallint NOT NULL DEFAULT 0;
