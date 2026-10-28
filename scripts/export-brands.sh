#!/usr/bin/env bash
# Escribe scripts/seed-brands.sql con las marcas de la base local (nombre, color, zona horaria).
set -euo pipefail
cd "$(dirname "$0")/.."
docker exec supabase_db_programador-redes psql -U postgres -d postgres -At -c \
  "select format('insert into public.brands (name, color, timezone) values (%L, %L, %L);', name, color, timezone) from public.brands where name not like 'Prueba %' order by name" \
  > scripts/seed-brands.sql
echo "Listo: scripts/seed-brands.sql ($(wc -l < scripts/seed-brands.sql) marcas)"
