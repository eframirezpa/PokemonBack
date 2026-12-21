-- Mapas de combate, etapa 3: niebla y zonas prohibidas.
--
-- Las dos son capas por casilla: un bit por casilla, fila a fila, en base64
-- (lib/mapa.js). Un mapa de 400 x 400 son 20 KB; uno normal, unos bytes.
--
-- mapa_niebla: 1 = casilla revelada. NULL = todo tapado (así entra un mapa).
-- mapa_zonas:  1 = casilla prohibida para los jugadores. NULL = ninguna.
--
-- Si al recalibrar cambia el número de casillas, las dos vuelven a NULL: los
-- bits ya no corresponden a las mismas casillas.
ALTER TABLE "{{schema}}"."mapa"
  ADD COLUMN IF NOT EXISTS mapa_niebla text NULL,
  ADD COLUMN IF NOT EXISTS mapa_zonas  text NULL;
