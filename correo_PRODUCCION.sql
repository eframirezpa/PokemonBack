-- =====================================================================
-- Producción (Supabase) · correo de los usuarios (2026-11-25)
--   - Registro con confirmación por correo
--   - Restablecer contraseña por correo
--   - Asociar o cambiar el correo desde "Mi cuenta"
--
-- Corresponde a migrations/0015_correo_usuarios.sql.
-- Aplicar ANTES de desplegar el back nuevo: el login lee user_activo.
--
-- - Va en una transacción y se puede ejecutar más de una vez.
-- - Solo agrega columnas y una tabla nueva: no borra ni modifica datos.
--   Los usuarios existentes quedan activos y sin correo: siguen entrando igual.
-- =====================================================================

BEGIN;

-- Correo de los usuarios: registro con confirmación, reset de contraseña y
-- cambio de correo. El correo es opcional: quien no tiene sigue entrando con
-- su usuario y contraseña como siempre.
--
-- usuarios.user_email       correo confirmado (único, sin distinguir mayúsculas)
-- usuarios.user_activo      false mientras un registro no confirme su correo
-- usuario_token             enlaces de un solo uso que se mandan por correo:
--                           'registro', 'reset' y 'correo' (cambio de correo).
--                           Se guarda el hash del token, nunca el token.
ALTER TABLE juego."usuarios"
  ADD COLUMN IF NOT EXISTS user_email  text,
  ADD COLUMN IF NOT EXISTS user_activo boolean NOT NULL DEFAULT true;

CREATE UNIQUE INDEX IF NOT EXISTS usuarios_email_unico
  ON juego."usuarios" (lower(user_email))
  WHERE user_email IS NOT NULL;

CREATE TABLE IF NOT EXISTS juego."usuario_token" (
  token_id    serial      PRIMARY KEY,
  user_id     integer     NOT NULL REFERENCES juego."usuarios"(user_id) ON DELETE CASCADE,
  tipo        text        NOT NULL CHECK (tipo IN ('registro', 'reset', 'correo')),
  token_hash  text        NOT NULL UNIQUE,
  email       text,
  expira      timestamptz NOT NULL,
  usado_at    timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usuario_token_user_tipo
  ON juego."usuario_token" (user_id, tipo);

INSERT INTO juego.schema_migrations (name) VALUES
  ('0015_correo_usuarios.sql')
ON CONFLICT (name) DO NOTHING;

COMMIT;

-- ── Verificación (ejecútala después; debe devolver 4 filas con ok = true) ──
SELECT 'usuarios.user_email' AS objeto,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'juego'
                AND table_name = 'usuarios' AND column_name = 'user_email') AS ok
UNION ALL
SELECT 'usuarios.user_activo',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'juego'
                AND table_name = 'usuarios' AND column_name = 'user_activo')
UNION ALL
SELECT 'tabla usuario_token',
       EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'juego'
                AND table_name = 'usuario_token')
UNION ALL
SELECT 'todos los usuarios existentes activos',
       NOT EXISTS (SELECT 1 FROM juego.usuarios WHERE user_activo = false);
