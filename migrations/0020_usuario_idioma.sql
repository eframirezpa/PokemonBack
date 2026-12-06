-- Idiomas, etapa 1 (plan aprobado el 2026-12-03): el idioma que eligió cada
-- usuario en "Mi cuenta". Español por defecto; por ahora solo 'es' y 'en'.
-- Lo leen el login (para arrancar la interfaz en su idioma) y, más adelante,
-- los correos y los textos de catálogo traducidos.
ALTER TABLE "{{schema}}"."usuarios"
  ADD COLUMN IF NOT EXISTS idioma text NOT NULL DEFAULT 'es';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'usuarios_idioma_check') THEN
    ALTER TABLE "{{schema}}"."usuarios"
      ADD CONSTRAINT usuarios_idioma_check CHECK (idioma IN ('es', 'en'));
  END IF;
END $$;
