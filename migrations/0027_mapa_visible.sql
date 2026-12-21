-- Mapas de combate: el DM prepara el mapa a escondidas y lo muestra cuando está listo.
--
-- partida_mapa_visible: false = el mapa puesto en la mesa solo lo ve el DM
--   (los jugadores y la pestaña Espectador siguen con la mesa de siempre).
--   Cada mapa que se pone en la mesa entra oculto.
ALTER TABLE "{{schema}}"."partida"
  ADD COLUMN IF NOT EXISTS partida_mapa_visible boolean NOT NULL DEFAULT false;

-- Los mapas que ya estaban en la mesa se siguen viendo
UPDATE "{{schema}}"."partida" SET partida_mapa_visible = true WHERE id_mapa_activo IS NOT NULL;
