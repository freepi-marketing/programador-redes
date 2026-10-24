#!/usr/bin/env bash
# Exporta API_URL, ANON_KEY, SERVICE_ROLE_KEY… de la instancia local de Supabase y ejecuta el comando.
set -euo pipefail
set -a
eval "$(supabase status -o env)"
set +a
exec "$@"
