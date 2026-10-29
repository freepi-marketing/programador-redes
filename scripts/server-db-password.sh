#!/usr/bin/env bash
# Actualiza solo la contraseña de la base en el respaldo del servidor (arma la cadena del pooler, sin mostrarla).
# Uso: scripts/server-db-password.sh <ip-del-servidor> <ref-del-proyecto> <host-del-pooler>
set -euo pipefail
IP=${1:?Falta la IP}
REF=${2:?Falta el Reference ID}
POOLER=${3:?Falta el host del pooler, por ejemplo aws-0-eu-north-1.pooler.supabase.com}
read -r -s -p "Contraseña de la base de Supabase (no se muestra): " PW; echo
[ -n "$PW" ] || { echo "Vacía; no se cambió nada."; exit 1; }
ENC=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$PW")
URL="postgresql://postgres.$REF:$ENC@$POOLER:5432/postgres"
printf '%s\n' "$URL" | ssh "deploy@$IP" 'read -r url; f=/opt/programador/env/backup.env; grep -v "^DATABASE_URL=" "$f" > "$f.tmp"; printf "DATABASE_URL=%s\n" "$url" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"'
echo "Listo: contraseña guardada en el servidor."
