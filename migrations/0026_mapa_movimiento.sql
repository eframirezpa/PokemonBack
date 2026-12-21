-- Mapas de combate, etapa 4: movimiento limitado por turno.
--
-- token_mov_usado: pies que el token lleva gastados en el turno token_mov_turno
--   ("ronda.turno" de la iniciativa). En cualquier otro turno cuenta como 0:
--   así el gasto se reinicia solo al pasar turno, sin tocar las filas.
-- token_prev: dónde estaba y cuánto llevaba gastado antes de su último
--   movimiento ({ col, fila, usado, turno }), para que el DM pueda deshacerlo.
ALTER TABLE "{{schema}}"."mapa_token"
  ADD COLUMN IF NOT EXISTS token_mov_usado integer NOT NULL DEFAULT 0 CHECK (token_mov_usado >= 0),
  ADD COLUMN IF NOT EXISTS token_mov_turno text NULL,
  ADD COLUMN IF NOT EXISTS token_prev jsonb NULL;

-- Personajes con la velocidad mal escrita (3 en vez de 30 ft): con el límite
-- por turno no podrían moverse ni una casilla.
UPDATE "{{schema}}"."personaje" SET personaje_speed = 30 WHERE personaje_speed = 3;
