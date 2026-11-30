-- Límite de intentos (login, registro, "olvidé mi contraseña").
--
-- Antes la cuenta vivía en la memoria de cada instancia: en Vercel hay varias
-- y cada una llevaba la suya, así que el tope real era N veces el configurado
-- y se perdía en cada arranque en frío. Aquí lo comparten todas.
--
-- Una fila por intento. `clave` es "<nombre>:<ip o usuario>". Las filas viejas
-- las borra el propio middleware al pasar.
CREATE TABLE IF NOT EXISTS "{{schema}}"."limite_intento" (
  id_intento  bigserial   PRIMARY KEY,
  clave       text        NOT NULL,
  momento     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS limite_intento_clave_momento
  ON "{{schema}}"."limite_intento" (clave, momento);
