#!/usr/bin/env bash
# Escribe en el servidor web.env, worker.env, build.env y backup.env sin mostrar secretos.
# Reutiliza de apps/web/.env.local las llaves de Meta e Instagram, y de ahí (o de apps/worker/.env) las de R2; pide lo de Supabase en la nube.
# Uso: scripts/server-env.sh <ip-del-servidor>
set -euo pipefail
IP=${1:?Falta la IP del servidor}
HOST="${IP//./-}.sslip.io"
cd "$(dirname "$0")/.."
# Busca la variable en apps/web/.env.local y, si no está o está vacía, en apps/worker/.env.
val() {
  local f v
  for f in apps/web/.env.local apps/worker/.env; do
    [ -f "$f" ] || continue
    v=$(grep -E "^$1=" "$f" | head -1 | cut -d= -f2- || true)
    if [ -n "$v" ]; then printf '%s' "$v"; return; fi
  done
}

read -r -p "URL del proyecto de Supabase (https://xxxx.supabase.co): " SB_URL
read -r -s -p "Publishable key de Supabase (no se muestra): " SB_ANON; echo
read -r -s -p "Secret key de Supabase (no se muestra): " SB_SERVICE; echo
read -r -s -p "Cadena de conexión del pooler en modo sesión, con contraseña (no se muestra): " DB_URL; echo
read -r -p "Bucket de R2 de producción [programador-prod]: " BUCKET; BUCKET=${BUCKET:-programador-prod}
read -r -p "¿Usar un token de R2 distinto al de desarrollo? (s/N): " NEW_R2
R2_KEY=$(val R2_ACCESS_KEY_ID); R2_SECRET=$(val R2_SECRET_ACCESS_KEY)
if [ "${NEW_R2:-n}" = "s" ]; then
  read -r -p "Access Key ID de R2: " R2_KEY
  read -r -s -p "Secret Access Key de R2 (no se muestra): " R2_SECRET; echo
fi
STATE_SECRET=$(openssl rand -hex 32)

tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT; umask 077
cat > "$tmp/web.env" <<EOT
NEXT_PUBLIC_SUPABASE_URL=$SB_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=$SB_ANON
SUPABASE_SERVICE_ROLE_KEY=$SB_SERVICE
SITE_URL=https://$HOST
OAUTH_STATE_SECRET=$STATE_SECRET
META_APP_ID=$(val META_APP_ID)
META_APP_SECRET=$(val META_APP_SECRET)
META_GRAPH_VERSION=$(val META_GRAPH_VERSION)
META_LOGIN_CONFIG_ID=$(val META_LOGIN_CONFIG_ID)
INSTAGRAM_APP_ID=$(val INSTAGRAM_APP_ID)
INSTAGRAM_APP_SECRET=$(val INSTAGRAM_APP_SECRET)
R2_ACCOUNT_ID=$(val R2_ACCOUNT_ID)
R2_ACCESS_KEY_ID=$R2_KEY
R2_SECRET_ACCESS_KEY=$R2_SECRET
R2_BUCKET=$BUCKET
EOT
cat > "$tmp/worker.env" <<EOT
SUPABASE_URL=$SB_URL
SUPABASE_SERVICE_ROLE_KEY=$SB_SERVICE
SITE_URL=https://$HOST
META_APP_SECRET=$(val META_APP_SECRET)
META_GRAPH_VERSION=$(val META_GRAPH_VERSION)
R2_ACCOUNT_ID=$(val R2_ACCOUNT_ID)
R2_ACCESS_KEY_ID=$R2_KEY
R2_SECRET_ACCESS_KEY=$R2_SECRET
R2_BUCKET=$BUCKET
EOT
# Las llaves de Zernio y Notion se agregan a mano en el servidor: reescribir este archivo no debe borrarlas.
ssh "deploy@$IP" 'grep -E "^(ZERNIO_API_KEY|NOTION_TOKEN)=" /opt/programador/env/web.env 2>/dev/null || true' >> "$tmp/web.env"
# Los avisos se configuran con scripts/telegram-key.sh: reescribir este archivo no debe apagarlos.
ssh "deploy@$IP" 'grep -E "^TELEGRAM_(BOT_TOKEN|CHAT_ID)=" /opt/programador/env/worker.env 2>/dev/null || true' >> "$tmp/worker.env"
cat > "$tmp/build.env" <<EOT
NEXT_PUBLIC_SUPABASE_URL=$SB_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=$SB_ANON
SITE_HOST=$HOST
EOT
cat > "$tmp/backup.env" <<EOT
DATABASE_URL=$DB_URL
R2_ACCOUNT_ID=$(val R2_ACCOUNT_ID)
R2_ACCESS_KEY_ID=$R2_KEY
R2_SECRET_ACCESS_KEY=$R2_SECRET
R2_BUCKET=$BUCKET
EOT
scp -q "$tmp"/*.env "deploy@$IP:/opt/programador/env/"
ssh "deploy@$IP" 'chmod 600 /opt/programador/env/*.env'
echo "Listo: variables escritas en el servidor para https://$HOST"
