-- Mapas de combate, etapa 8: figuras que el DM pinta sobre el mapa.
--
-- mapa_figuras: lista de { id, forma, col, fila, ancho, alto, color, relleno }
--   (forma: estrella | triangulo | circulo | cuadrado; el rectángulo va en casillas). NULL = ninguna.
ALTER TABLE "{{schema}}"."mapa" ADD COLUMN IF NOT EXISTS mapa_figuras jsonb NULL;
