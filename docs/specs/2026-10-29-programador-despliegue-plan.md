# Despliegue en la nube — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Poner el programador en un servidor Hetzner con https vía sslip.io, la base en Supabase en la nube y los archivos en R2 `programador-prod`, para usarlo desde el celular y que publique con la Mac apagada.

**Architecture:**
- **Servidor:** un solo servidor con Docker Compose que corre `web` (Next.js `standalone`), `worker` (Node + ffmpeg) y `caddy` (https automático).
- **Código:** se manda desde la Mac con `rsync` y se construye en el servidor.
- **Secretos:** viven solo en `/opt/programador/env/*.env` (600), escritos por un script que los pide sin mostrarlos.
- **Base de datos:** Supabase en la nube recibe las mismas migraciones con `supabase db push`.
- **Respaldo:** un timer de systemd hace un `pg_dump` semanal a R2.

**Tech Stack:** Hetzner CX22 (Ubuntu 24.04), Docker + Compose v2 (paquetes de Ubuntu), Caddy 2, Node 24, pnpm 12, Supabase CLI, Cloudflare R2, sslip.io.

**Spec:** `programador-redes/docs/specs/2026-10-29-programador-despliegue.md`

---

## Reglas para quien ejecute

- **Dónde trabajar:** repo `/Users/javierlara/Documents/Claude/Projects/programador-redes`.
- **Base local:** **NUNCA** `supabase db reset`. No uses `supabase db push` contra la base local (es solo para el proyecto en la nube, ya enlazado).
- **Compilación en la Mac:** **NUNCA** `next build` / `pnpm build` en la Mac: rompe el servidor de desarrollo. La construcción se hace en el servidor, dentro de Docker.
- **Secretos:** nunca en el chat, en git ni en la salida de comandos (no `cat` de archivos `.env`). Se escriben con los scripts de este plan.
- **Permisos:** las acciones en cuentas del usuario (Hetzner, Supabase, Cloudflare, Meta) las hace el usuario, guiado. El controlador ejecuta comandos en el servidor solo con su permiso.
- **Commits:** en español, terminando con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `apps/web/next.config.ts`, `apps/web/package.json` | Build `standalone` y dependencias de S3 |
| `.dockerignore` | No mandar `node_modules`, `.next`, `.env*` ni otros pesados a la imagen |
| `deploy/web.Dockerfile`, `deploy/worker.Dockerfile` | Imágenes |
| `deploy/docker-compose.yml`, `deploy/Caddyfile` | Servicios y https |
| `deploy/backup.sh`, `deploy/programador-backup.service`, `.timer` | Respaldo semanal |
| `scripts/server-bootstrap.remote.sh` | Preparar el servidor (se ejecuta como root por SSH) |
| `scripts/server-env.sh` | Escribir los `.env` del servidor sin mostrarlos |
| `scripts/deploy.sh` | Mandar el código y levantar |
| `scripts/export-brands.sh` | Generar el SQL de las 4 marcas desde la base local |

---

### Task 1: Preparar el repo para producción

**Files:** los de la tabla.

- [ ] **Step 1: Next en modo standalone y dependencias**

`apps/web/next.config.ts` (reemplazo completo):

```ts
import path from 'node:path'
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  transpilePackages: ['@programador/db', '@programador/publishers', '@programador/storage'],
  // Servidor autónomo para la imagen de Docker; el rastreo de archivos parte de la raíz del monorepo.
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
}

export default nextConfig
```

Agrega al panel las dependencias que usa `packages/storage` (quitan la advertencia "can't be external" y las necesita el modo `standalone`):

```bash
pnpm --filter @programador/web add @aws-sdk/client-s3@^3.700.0 @aws-sdk/s3-request-presigner@^3.700.0
```

Si `apps/web/public` no existe, créala con un `.gitkeep` (la imagen la copia).

- [ ] **Step 2: Imágenes**

`.dockerignore` (raíz del repo):

```
**/node_modules
**/.next
**/.env
**/.env.*
**/*.log
.git
supabase/.temp
supabase/.branches
docs
```

`deploy/web.Dockerfile`:

```dockerfile
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@12.15.0 --activate
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
# Las variables NEXT_PUBLIC_* se incrustan al construir.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
RUN pnpm --filter @programador/web build

FROM node:24-bookworm-slim AS run
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
```

`deploy/worker.Dockerfile`:

```dockerfile
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@12.15.0 --activate
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter @programador/worker...
WORKDIR /repo/apps/worker
USER node
CMD ["./node_modules/.bin/tsx", "src/index.ts"]
```

- [ ] **Step 3: Servicios y https**

`deploy/docker-compose.yml`:

```yaml
# Se usa con: docker compose --env-file /opt/programador/env/build.env -f deploy/docker-compose.yml up -d --build
name: programador
services:
  web:
    build:
      context: ..
      dockerfile: deploy/web.Dockerfile
      args:
        NEXT_PUBLIC_SUPABASE_URL: ${NEXT_PUBLIC_SUPABASE_URL}
        NEXT_PUBLIC_SUPABASE_ANON_KEY: ${NEXT_PUBLIC_SUPABASE_ANON_KEY}
    env_file: /opt/programador/env/web.env
    restart: unless-stopped
    expose: ["3000"]
  worker:
    build:
      context: ..
      dockerfile: deploy/worker.Dockerfile
    env_file: /opt/programador/env/worker.env
    restart: unless-stopped
  caddy:
    image: caddy:2
    ports: ["80:80", "443:443"]
    environment:
      SITE_HOST: ${SITE_HOST}
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on: [web]
    restart: unless-stopped
volumes:
  caddy_data: {}
  caddy_config: {}
```

`deploy/Caddyfile`:

```
{$SITE_HOST} {
	encode zstd gzip
	reverse_proxy web:3000
}
```

- [ ] **Step 4: Respaldo semanal**

`deploy/backup.sh`:

```bash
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
```

`deploy/programador-backup.service`:

```ini
[Unit]
Description=Respaldo semanal del programador a R2
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
User=deploy
ExecStart=/opt/programador/app/deploy/backup.sh
```

`deploy/programador-backup.timer`:

```ini
[Unit]
Description=Respaldo semanal del programador

[Timer]
OnCalendar=Sun *-*-* 04:00:00
Persistent=true

[Install]
WantedBy=timers.target
```

- [ ] **Step 5: Scripts**

`scripts/server-bootstrap.remote.sh` (se manda por SSH a root; no se ejecuta en la Mac):

```bash
#!/usr/bin/env bash
# Prepara un Ubuntu 24.04 recién creado: actualizaciones, Docker, firewall, usuario deploy, solo llave SSH.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get -y upgrade
apt-get install -y docker.io docker-compose-v2 ufw unattended-upgrades rsync
systemctl enable --now docker
dpkg-reconfigure -f noninteractive unattended-upgrades

id deploy >/dev/null 2>&1 || adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
install -m 600 -o deploy -g deploy /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
install -d -m 755 -o deploy -g deploy /opt/programador /opt/programador/app
install -d -m 700 -o deploy -g deploy /opt/programador/env

sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#\?PermitRootLogin .*/PermitRootLogin prohibit-password/' /etc/ssh/sshd_config
systemctl reload ssh

ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
echo "servidor listo"
```

`scripts/server-env.sh` (se ejecuta en la Mac):

```bash
#!/usr/bin/env bash
# Escribe en el servidor web.env, worker.env, build.env y backup.env sin mostrar secretos.
# Reutiliza de apps/web/.env.local las llaves de Meta, Instagram y R2; pide lo de Supabase en la nube.
# Uso: scripts/server-env.sh <ip-del-servidor>
set -euo pipefail
IP=${1:?Falta la IP del servidor}
HOST="${IP//./-}.sslip.io"
LOCAL=apps/web/.env.local
val() { grep -E "^$1=" "$LOCAL" | head -1 | cut -d= -f2-; }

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
cat > "$tmp/web.env" <<EOF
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
EOF
cat > "$tmp/worker.env" <<EOF
SUPABASE_URL=$SB_URL
SUPABASE_SERVICE_ROLE_KEY=$SB_SERVICE
META_APP_SECRET=$(val META_APP_SECRET)
META_GRAPH_VERSION=$(val META_GRAPH_VERSION)
R2_ACCOUNT_ID=$(val R2_ACCOUNT_ID)
R2_ACCESS_KEY_ID=$R2_KEY
R2_SECRET_ACCESS_KEY=$R2_SECRET
R2_BUCKET=$BUCKET
EOF
cat > "$tmp/build.env" <<EOF
NEXT_PUBLIC_SUPABASE_URL=$SB_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=$SB_ANON
SITE_HOST=$HOST
EOF
cat > "$tmp/backup.env" <<EOF
DATABASE_URL=$DB_URL
R2_ACCOUNT_ID=$(val R2_ACCOUNT_ID)
R2_ACCESS_KEY_ID=$R2_KEY
R2_SECRET_ACCESS_KEY=$R2_SECRET
R2_BUCKET=$BUCKET
EOF
scp -q "$tmp"/*.env "deploy@$IP:/opt/programador/env/"
ssh "deploy@$IP" 'chmod 600 /opt/programador/env/*.env'
echo "Listo: variables escritas en el servidor para https://$HOST"
```

Nota: si `apps/web/.env.local` no tiene alguna de las variables reutilizadas, el script escribe la línea vacía. Revisa los nombres antes de correrlo, sin mostrar valores: `grep -oE '^[A-Z_]+=' apps/web/.env.local`.

`scripts/deploy.sh` (se ejecuta en la Mac):

```bash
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
```

`scripts/export-brands.sh` (genera el SQL de las marcas desde la base local; no tiene secretos):

```bash
#!/usr/bin/env bash
# Escribe scripts/seed-brands.sql con las marcas de la base local (nombre, color, zona horaria).
set -euo pipefail
cd "$(dirname "$0")/.."
docker exec supabase_db_programador-redes psql -U postgres -d postgres -At -c \
  "select format('insert into public.brands (name, color, timezone) values (%L, %L, %L);', name, color, timezone) from public.brands where name not like 'Prueba %' order by name" \
  > scripts/seed-brands.sql
echo "Listo: scripts/seed-brands.sql ($(wc -l < scripts/seed-brands.sql) marcas)"
```

Haz ejecutables los scripts: `chmod +x scripts/*.sh deploy/backup.sh`.

- [ ] **Step 6: Verificar**

Run: `pnpm test && pnpm typecheck && pnpm --filter @programador/web lint && bash -n scripts/server-env.sh scripts/deploy.sh scripts/export-brands.sh scripts/server-bootstrap.remote.sh deploy/backup.sh`
Expected: todo pasa (el `bash -n` no imprime nada). No corras `next build` en la Mac.

- [ ] **Step 7: Commit**

```bash
git add apps/web/next.config.ts apps/web/package.json pnpm-lock.yaml .dockerignore deploy scripts apps/web/public
git commit -m "feat: imágenes, compose, https y scripts para desplegar en un servidor"
```

---

### Task 2: Cuentas (lo hace el usuario, guiado por el controlador)

- [ ] **Step 1: Llave SSH en la Mac** (no hay ninguna en `~/.ssh`):

```bash
ssh-keygen -t ed25519 -C "programador" -f ~/.ssh/id_ed25519
```

Puede pedir una frase de paso (opcional). La llave pública (`~/.ssh/id_ed25519.pub`) es la que se pega en Hetzner; esa sí se puede mostrar.

- [ ] **Step 2: Hetzner Cloud:**
  1. Crear cuenta y proyecto "programador".
  2. Crear servidor: **CX22**, imagen **Ubuntu 24.04**, ubicación Ashburn (EE. UU.) o la más cercana disponible, con la llave SSH del paso 1, IPv4 incluida.
  3. Anotar la IP pública.

- [ ] **Step 3: Supabase:**
  1. Crear un proyecto nuevo "programador" en la región de EE. UU. más cercana, con una contraseña de base fuerte guardada en el gestor de contraseñas del usuario.
  2. De "Project Settings → API keys", tener a la mano: URL, publishable key y secret key.
  3. De "Connect", la cadena del **Session pooler**.
  4. Todo eso se pega solo en los scripts.

- [ ] **Step 4: Cloudflare R2, bucket `programador-prod`:**
  1. Agregar a su política CORS el origen `https://<ip-con-guiones>.sslip.io`, con métodos `PUT` y `GET`, encabezados `*` y `ExposeHeaders: ["ETag"]`.
  2. Revisar que el token de R2 tenga permiso de escritura en `programador-prod`; si no, crear uno nuevo con lectura y escritura en ambos buckets.

- [ ] **Step 5: Meta (developers.facebook.com, la app):**
  1. **Configuración básica → Dominios de la app:** agregar `<ip-con-guiones>.sslip.io`.
  2. **Facebook Login for Business → Configuración:** agregar a "URI de redireccionamiento de OAuth válidos" `https://<host>/api/oauth/meta/callback`.
  3. **Instagram → Configurar el inicio de sesión para empresas:** agregar `https://<host>/api/oauth/instagram/callback`.

---

### Task 3: Base de datos en la nube

- [ ] **Step 1: Enlazar y aplicar migraciones** (el usuario corre los comandos que piden contraseña o navegador):

```bash
cd /Users/javierlara/Documents/Claude/Projects/programador-redes && supabase login
cd /Users/javierlara/Documents/Claude/Projects/programador-redes && supabase link --project-ref <ref-del-proyecto>
cd /Users/javierlara/Documents/Claude/Projects/programador-redes && supabase db push
```

Expected: aplica las 20+ migraciones sin error. Si alguna falla en la nube (por ejemplo por permisos de un esquema), corrígela con una migración nueva y compatible con local; no edites las ya aplicadas localmente.

- [ ] **Step 2: Auth en el panel de Supabase:**
  1. **URL Configuration:** Site URL `https://<host>` y Redirect URLs `https://<host>/auth/callback`.
  2. **Providers → Email:** activado, con "Confirm email" encendido.

- [ ] **Step 3: Datos iniciales:** genera las marcas (`scripts/export-brands.sh`) y, en el SQL Editor de Supabase, ejecuta el contenido de `scripts/seed-brands.sql` más la línea siguiente, con el correo real que el usuario confirme:

```sql
insert into public.allowed_emails (email) values ('<correo-del-usuario>');
```

- [ ] **Step 4: Commit** de `scripts/seed-brands.sql` (si el usuario está de acuerdo; solo contiene nombres, colores y zonas horarias) y de cualquier migración de compatibilidad.

---

### Task 4: Servidor y primer despliegue (controlador, con permiso)

- [ ] **Step 1: Preparar el servidor:**

```bash
ssh root@<ip> 'bash -s' < /Users/javierlara/Documents/Claude/Projects/programador-redes/scripts/server-bootstrap.remote.sh
```

Expected: termina con `servidor listo`. Después, `ssh deploy@<ip> docker ps` funciona sin contraseña.

- [ ] **Step 2: Variables:** el usuario corre (pide los datos de Supabase sin mostrarlos):

```bash
cd /Users/javierlara/Documents/Claude/Projects/programador-redes && scripts/server-env.sh <ip>
```

- [ ] **Step 3: Desplegar:**

```bash
cd /Users/javierlara/Documents/Claude/Projects/programador-redes && scripts/deploy.sh <ip>
```

Expected:
- Construye las dos imágenes; la primera vez tarda varios minutos.
- `ssh deploy@<ip> 'cd /opt/programador/app && docker compose -f deploy/docker-compose.yml ps'` muestra `web`, `worker` y `caddy` en `running`.
- `curl -sI https://<host>/login` responde `200` con certificado válido.
- `docker compose logs worker` muestra `worker iniciado`.

Si la construcción del panel falla, lee el error en los logs de `docker compose build`. Los casos típicos son una dependencia faltante en `standalone` o una variable `NEXT_PUBLIC_*` vacía: corrige en el repo, haz commit y vuelve a `deploy.sh`.

- [ ] **Step 4: Respaldo:**

```bash
ssh deploy@<ip> 'sudo cp /opt/programador/app/deploy/programador-backup.* /etc/systemd/system/'
```

Si `deploy` no tiene sudo, usa `root@<ip>` para este paso. Luego: `systemctl daemon-reload && systemctl enable --now programador-backup.timer`, y una corrida manual: `systemctl start programador-backup.service`, cuyo `journalctl -u programador-backup` debe decir `respaldo listo`. Confirma el archivo en R2 (`backups/`).

---

### Task 5: Prueba completa en producción (con el usuario)

1. **Entrar desde el celular:** abrir `https://<host>` en el celular y pedir el link con el correo real; llega al buzón y se entra.
2. **Marcas:** en Marcas aparecen las 4.
3. **Freeleads:** "Conectar Facebook / Instagram" → página e @freeleadscrm.
4. **Freeby:** "Conectar Facebook / Instagram" para la página freeby.mx, y "Conectar solo Instagram" para @freeby.mx (sin túnel).
5. **Archivos:** subir una imagen 3:4 desde el editor. Pasa de "Procesando…" a lista, lo que confirma R2 `programador-prod` y el worker.
6. **Prueba sin publicar** (solo contenedor) en @freeleadscrm y @freeby.mx con un script temporal en el servidor (`docker compose exec worker …`), borrado al terminar. Publicar de verdad solo si el usuario lo pide y elige qué.
7. **Reinicio:** `ssh root@<ip> reboot`. A los 2 minutos `https://<host>` responde otra vez y el worker está corriendo.
8. **Memoria:** actualizar la memoria del proyecto con la IP o el host, cómo desplegar (`scripts/deploy.sh <ip>`) y dónde están los respaldos.
