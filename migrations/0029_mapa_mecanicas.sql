-- Mapas de combate, etapa 8: mecánicas.
--
-- mapa_muro: muros, un bit por casilla (1 = no se pasa ni se ve a través). NULL = ninguno.
-- token_mov_retiro: 1 si se retiró (Disengage) en el turno token_mov_turno: ese turno no provoca ataques de oportunidad.
-- token_mov_diag: diagonales 5-10-5. 1 si la próxima diagonal del turno token_mov_turno cuesta el doble.
-- token_reac_ciclo: lo del DM, la ronda en la que gastó su reacción (un ataque de oportunidad por ronda).
ALTER TABLE "{{schema}}"."mapa" ADD COLUMN IF NOT EXISTS mapa_muro text NULL;
ALTER TABLE "{{schema}}"."mapa_token" ADD COLUMN IF NOT EXISTS token_mov_retiro smallint NOT NULL DEFAULT 0;
ALTER TABLE "{{schema}}"."mapa_token" ADD COLUMN IF NOT EXISTS token_mov_diag smallint NOT NULL DEFAULT 0;
ALTER TABLE "{{schema}}"."mapa_token" ADD COLUMN IF NOT EXISTS token_reac_ciclo integer NULL;
