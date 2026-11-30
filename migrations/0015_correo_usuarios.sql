-- Correo de los usuarios: registro con confirmación, reset de contraseña y
-- cambio de correo. El correo es opcional: quien no tiene sigue entrando con
-- su usuario y contraseña como siempre.
--
-- usuarios.user_email       correo confirmado (único, sin distinguir mayúsculas)
-- usuarios.user_activo      false mientras un registro no confirme su correo
-- usuario_token             enlaces de un solo uso que se mandan por correo:
--                           'registro', 'reset' y 'correo' (cambio de correo).
--                           Se guarda el hash del token, nunca el token.
ALTER TABLE "{{schema}}"."usuarios"
  ADD COLUMN IF NOT EXISTS user_email  text,
  ADD COLUMN IF NOT EXISTS user_activo boolean NOT NULL DEFAULT true;

CREATE UNIQUE INDEX IF NOT EXISTS usuarios_email_unico
  ON "{{schema}}"."usuarios" (lower(user_email))
  WHERE user_email IS NOT NULL;

CREATE TABLE IF NOT EXISTS "{{schema}}"."usuario_token" (
  token_id    serial      PRIMARY KEY,
  user_id     integer     NOT NULL REFERENCES "{{schema}}"."usuarios"(user_id) ON DELETE CASCADE,
  tipo        text        NOT NULL CHECK (tipo IN ('registro', 'reset', 'correo')),
  token_hash  text        NOT NULL UNIQUE,
  email       text,
  expira      timestamptz NOT NULL,
  usado_at    timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usuario_token_user_tipo
  ON "{{schema}}"."usuario_token" (user_id, tipo);
