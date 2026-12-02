#!/usr/bin/env bash
# Crea (o recrea) la base de datos de pruebas `pokemondnd_test` con la misma
# estructura que la local y los catálogos mínimos que usan las pruebas de la
# API (roles, habilidades, plantillas de NPC y un puñado de Pokémon). No copia usuarios, partidas ni personajes.
#
# Uso:  npm run test:db      (lee la conexión de back/.env)
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
export PGPASSWORD="$DB_PASSWORD" PGHOST="${DB_HOST:-localhost}" PGPORT="${DB_PORT:-5432}" PGUSER="$DB_USER"
ORIGEN="${DB_NAME}"; PRUEBAS="pokemondnd_test"; ESQUEMA="${DB_SCHEMA:-juego}"
[ "$ORIGEN" = "$PRUEBAS" ] && { echo "DB_NAME ya es la de pruebas"; exit 1; }

psql -d postgres -qc "DROP DATABASE IF EXISTS $PRUEBAS" -c "CREATE DATABASE $PRUEBAS"
pg_dump -d "$ORIGEN" --schema-only --no-owner --no-privileges -n "$ESQUEMA" | psql -d "$PRUEBAS" -q -v ON_ERROR_STOP=1 >/dev/null
pg_dump -d "$ORIGEN" --data-only --no-owner -t "$ESQUEMA.roles" -t "$ESQUEMA.schema_migrations" \
  -t "$ESQUEMA.skills" -t "$ESQUEMA.npc_monster" -t "$ESQUEMA.nombres_npc" | psql -d "$PRUEBAS" -q -v ON_ERROR_STOP=1 >/dev/null
psql -d "$ORIGEN" -Atc "COPY (SELECT * FROM $ESQUEMA.pokemon ORDER BY 1 LIMIT 5) TO STDOUT" \
  | psql -d "$PRUEBAS" -q -v ON_ERROR_STOP=1 -c "SET session_replication_role = replica" -c "COPY $ESQUEMA.pokemon FROM STDIN"
echo "Lista: $PRUEBAS"
