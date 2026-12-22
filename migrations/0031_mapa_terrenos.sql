-- Mapas de combate, etapa 9: terrenos especiales. Un bit por casilla; NULL = ninguna.
--
-- mapa_agua: solo se cruza bien nadando o volando; a los demás les cuesta el doble.
-- mapa_peligro: lava, púas…: al entrar (o empezar el turno dentro) el DM decide el daño.
-- mapa_cobertura: hierba alta, humo…: los ataques a distancia contra quien está dentro van con desventaja.
-- mapa_abismo: no se puede pisar; solo lo cruza quien vuela. No tapa la visión.
ALTER TABLE "{{schema}}"."mapa" ADD COLUMN IF NOT EXISTS mapa_agua text NULL;
ALTER TABLE "{{schema}}"."mapa" ADD COLUMN IF NOT EXISTS mapa_peligro text NULL;
ALTER TABLE "{{schema}}"."mapa" ADD COLUMN IF NOT EXISTS mapa_cobertura text NULL;
ALTER TABLE "{{schema}}"."mapa" ADD COLUMN IF NOT EXISTS mapa_abismo text NULL;
