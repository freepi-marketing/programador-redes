#!/usr/bin/env bash
# Guarda el token del bot y el grupo de Telegram en el worker del servidor, sin mostrar el token.
# Uso: scripts/telegram-key.sh <ip-del-servidor>
set -euo pipefail
IP=${1:?Falta la IP del servidor}
read -r -s -p "Token del bot de Telegram (no se muestra): " TOKEN; echo
[[ "$TOKEN" =~ ^[0-9]+:[A-Za-z0-9_-]+$ ]] || { echo "No parece un token de bot; no se cambió nada."; exit 1; }
read -r -p "Id del grupo (número, suele empezar con -): " CHAT
[[ "$CHAT" =~ ^-?[0-9]+$ ]] || { echo "No parece un id de grupo; no se cambió nada."; exit 1; }
# Los valores viajan por la entrada estándar, no en la línea de comandos.
printf '%s\n%s\n' "$TOKEN" "$CHAT" | ssh "deploy@$IP" 'umask 077; read -r t; read -r c; f=/opt/programador/env/worker.env; grep -vE "^(TELEGRAM_BOT_TOKEN|TELEGRAM_CHAT_ID)=" "$f" > "$f.tmp" || true; printf "TELEGRAM_BOT_TOKEN=%s\nTELEGRAM_CHAT_ID=%s\n" "$t" "$c" >> "$f.tmp"; grep -q "^SITE_URL=" "$f.tmp" || grep "^SITE_URL=" /opt/programador/env/web.env >> "$f.tmp" || true; mv "$f.tmp" "$f"; chmod 600 "$f"; cd /opt/programador/app && docker compose --env-file /opt/programador/env/build.env -f deploy/docker-compose.yml up -d --force-recreate worker >/dev/null'
echo "Listo en el servidor. La primera vuelta registra lo existente sin enviar nada; los avisos empiezan con lo nuevo."
