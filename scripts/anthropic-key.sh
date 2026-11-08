#!/usr/bin/env bash
# Guarda la llave de la API de Claude en el worker y la web del servidor, sin mostrarla.
# La usan el mensaje para el equipo (worker) y "Sugerir con IA" del editor (web).
# Uso: scripts/anthropic-key.sh <ip-del-servidor>
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
IP=${1:?Uso: scripts/anthropic-key.sh <ip-del-servidor>}
read -r -s -p "Llave de la API de Claude (sk-ant-…, no se muestra): " KEY; echo
[[ "$KEY" =~ ^sk-ant-[^[:space:]]+$ ]] || { echo "No parece una llave de Claude; no se cambió nada."; exit 1; }
# La llave viaja por la entrada estándar, no en la línea de comandos.
printf '%s\n' "$KEY" | ssh "deploy@$IP" 'umask 077; read -r k; for f in /opt/programador/env/worker.env /opt/programador/env/web.env; do grep -v "^ANTHROPIC_API_KEY=" "$f" > "$f.tmp" || true; printf "ANTHROPIC_API_KEY=%s\n" "$k" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"; done; cd /opt/programador/app && docker compose --env-file /opt/programador/env/build.env -f deploy/docker-compose.yml up -d --force-recreate worker web >/dev/null'
echo "Listo en el servidor: worker y web ya tienen la llave."
