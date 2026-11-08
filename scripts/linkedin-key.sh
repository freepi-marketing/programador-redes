#!/usr/bin/env bash
# Guarda el Client ID y el Client Secret de la app de LinkedIn en el panel local y en el servidor, sin mostrarlos.
# Uso: scripts/linkedin-key.sh [ip-del-servidor]
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
IP=${1:-}
read -r -p "Client ID de LinkedIn: " ID
read -r -s -p "Client Secret de LinkedIn (no se muestra): " SECRET; echo
[[ "$ID" =~ ^[A-Za-z0-9]+$ ]] || { echo "El Client ID no parece válido; no se cambió nada."; exit 1; }
[[ -n "$SECRET" && ! "$SECRET" =~ [[:space:]] ]] || { echo "El Client Secret está vacío o tiene espacios; no se cambió nada."; exit 1; }
f=apps/web/.env.local
touch "$f"; grep -v -e '^LINKEDIN_CLIENT_ID=' -e '^LINKEDIN_CLIENT_SECRET=' "$f" > "$f.tmp" || true
printf 'LINKEDIN_CLIENT_ID=%s\nLINKEDIN_CLIENT_SECRET=%s\n' "$ID" "$SECRET" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"
echo "Listo en local (reinicia pnpm dev para que las lea)."
if [ -n "$IP" ]; then
  # Las llaves viajan por la entrada estándar, no en la línea de comandos.
  printf '%s\n%s\n' "$ID" "$SECRET" | ssh "deploy@$IP" 'umask 077; read -r i; read -r s; f=/opt/programador/env/web.env; grep -v -e "^LINKEDIN_CLIENT_ID=" -e "^LINKEDIN_CLIENT_SECRET=" "$f" > "$f.tmp" || true; printf "LINKEDIN_CLIENT_ID=%s\nLINKEDIN_CLIENT_SECRET=%s\n" "$i" "$s" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"; cd /opt/programador/app && docker compose --env-file /opt/programador/env/build.env -f deploy/docker-compose.yml up -d --force-recreate web >/dev/null'
  echo "Listo en el servidor."
fi
