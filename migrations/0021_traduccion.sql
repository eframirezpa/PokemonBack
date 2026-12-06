-- Idiomas, etapa 4 (plan aprobado el 2026-12-03): traducciones del catálogo.
-- El original de cada tabla (en inglés) no se toca: aquí va el texto en otro
-- idioma de un campo de un registro. La API lo agrega como `tr` solo para
-- mostrarlo; las reglas automáticas siguen leyendo la columna original.
--   tabla       'feats', 'moves', 'items'… (sin schema)
--   registro_id el id de la fila (feat_id, move_id…)
--   campo       la columna traducida ('feat_benefits')
--   origen      'ia' (traducción por lotes, etapa 6), 'pokeapi' (nombre oficial)
--               o 'manual'
--   revisado    lo marcó como bueno una persona
CREATE TABLE IF NOT EXISTS "{{schema}}"."traduccion" (
  tabla       text        NOT NULL,
  registro_id integer     NOT NULL,
  campo       text        NOT NULL,
  idioma      text        NOT NULL CHECK (idioma IN ('es', 'en')),
  texto       text        NOT NULL,
  origen      text        NOT NULL DEFAULT 'ia' CHECK (origen IN ('ia', 'pokeapi', 'manual')),
  revisado    boolean     NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tabla, registro_id, campo, idioma)
);

-- Para la búsqueda por nombre traducido (items, naturalezas)
CREATE INDEX IF NOT EXISTS traduccion_busqueda_idx
  ON "{{schema}}"."traduccion" (tabla, campo, idioma);
