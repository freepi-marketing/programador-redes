#!/usr/bin/env bash
# Respaldo semanal de los datos del programador (esquema public) a R2: backups/programador-AAAAMMDD-HHMM.dump
# Los tokens de las cuentas viven en Vault (cifrados con la llave del proyecto): tras restaurar en otro proyecto hay que reconectar.
set -euo pipefail
set -a; source /opt/programador/env/backup.env; set +a
stamp=$(date -u +%Y%m%d-%H%M)
file="/tmp/programador-$stamp.dump"
docker run --rm --network host postgres:17 pg_dump "$DATABASE_URL" --schema=public --no-owner --no-privileges --format=custom > "$file"
docker run --rm -v /tmp:/tmp -e AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" -e AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" -e AWS_DEFAULT_REGION=auto \
  amazon/aws-cli s3 cp "$file" "s3://$R2_BUCKET/backups/$(basename "$file")" --endpoint-url "https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com"
rm -f "$file"
echo "respaldo listo: backups/$(basename "$file")"
