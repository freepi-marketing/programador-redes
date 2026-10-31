#!/usr/bin/env bash
# Guarda el token de la integración de Notion en el panel local y en el servidor, sin mostrarlo.
# Uso: scripts/notion-key.sh [ip-del-servidor]
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
IP=${1:-}
read -r -s -p "Token de Notion (ntn_… o secret_…, no se muestra): " KEY; echo
[[ "$KEY" =~ ^(ntn|secret)_[^[:space:]]+$ ]] || { echo "No parece un token de Notion; no se cambió nada."; exit 1; }
f=apps/web/.env.local
touch "$f"; grep -v '^NOTION_TOKEN=' "$f" > "$f.tmp" || true
printf 'NOTION_TOKEN=%s\n' "$KEY" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"
echo "Listo en local (reinicia pnpm dev para que lo lea)."
if [ -n "$IP" ]; then
  # El token viaja por la entrada estándar, no en la línea de comandos.
  printf '%s\n' "$KEY" | ssh "deploy@$IP" 'umask 077; read -r k; f=/opt/programador/env/web.env; grep -v "^NOTION_TOKEN=" "$f" > "$f.tmp" || true; printf "NOTION_TOKEN=%s\n" "$k" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"; cd /opt/programador/app && docker compose --env-file /opt/programador/env/build.env -f deploy/docker-compose.yml up -d --force-recreate web >/dev/null'
  echo "Listo en el servidor."
fi
echo "Falta ligar la marca: ver docs/specs/2026-10-31-importar-notion.md (Puesta en marcha)."
