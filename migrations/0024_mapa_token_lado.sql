-- Mapas de combate, etapa 2: las criaturas grandes ocupan sus casillas.
--
-- token_lado es cuántas casillas mide el token por lado (5e: hasta Medium 1,
-- Large 2, Huge 3, Gargantuan 4). (token_col, token_fila) pasa a ser su
-- esquina superior izquierda. Lo calcula el servidor al colocar, a partir de
-- la talla de la criatura; se guarda para poder comprobar en una sola consulta
-- que dos tokens no se pisan.
ALTER TABLE "{{schema}}"."mapa_token"
  ADD COLUMN IF NOT EXISTS token_lado smallint NOT NULL DEFAULT 1 CHECK (token_lado BETWEEN 1 AND 4);
