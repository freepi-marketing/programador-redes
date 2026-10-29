#!/usr/bin/env bash
# Guarda la llave de API de Zernio en el panel local y en el servidor, sin mostrarla.
# Uso: scripts/zernio-key.sh [ip-del-servidor]
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
IP=${1:-}
read -r -s -p "Llave de API de Zernio (sk_… o zrk_…, no se muestra): " KEY; echo
[[ "$KEY" =~ ^(sk|zrk)_[^[:space:]]+$ ]] || { echo "No parece una llave de Zernio; no se cambió nada."; exit 1; }
f=apps/web/.env.local
touch "$f"; grep -v '^ZERNIO_API_KEY=' "$f" > "$f.tmp" || true
printf 'ZERNIO_API_KEY=%s\n' "$KEY" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"
echo "Listo en local (reinicia pnpm dev para que la lea)."
if [ -n "$IP" ]; then
  # La llave viaja por la entrada estándar, no en la línea de comandos.
  printf '%s\n' "$KEY" | ssh "deploy@$IP" 'umask 077; read -r k; f=/opt/programador/env/web.env; grep -v "^ZERNIO_API_KEY=" "$f" > "$f.tmp" || true; printf "ZERNIO_API_KEY=%s\n" "$k" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"; cd /opt/programador/app && docker compose --env-file /opt/programador/env/build.env -f deploy/docker-compose.yml up -d --force-recreate web >/dev/null'
  echo "Listo en el servidor."
fi
echo "Si cambiaste la llave, vuelve a ligar las cuentas de TikTok en cada marca (Conectar TikTok → Conectar o actualizar)."
