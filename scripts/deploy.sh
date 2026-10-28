#!/usr/bin/env bash
# Manda el código al servidor y levanta (o actualiza) panel, worker y https.
# Uso: scripts/deploy.sh <ip-del-servidor>
set -euo pipefail
IP=${1:?Falta la IP del servidor}
cd "$(dirname "$0")/.."
rsync -az --delete \
  --exclude node_modules --exclude .next --exclude '.env*' --exclude .git \
  --exclude 'supabase/.temp' --exclude 'supabase/.branches' \
  ./ "deploy@$IP:/opt/programador/app/"
ssh "deploy@$IP" 'cd /opt/programador/app && docker compose --env-file /opt/programador/env/build.env -f deploy/docker-compose.yml up -d --build && docker image prune -f'
echo "Desplegado en https://${IP//./-}.sslip.io"
