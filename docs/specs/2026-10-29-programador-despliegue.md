# Despliegue en la nube (Hetzner + Supabase + R2, con sslip.io)

Fecha: 2026-10-29 · Estado: aprobado por el usuario

## Objetivo

Usar el programador desde cualquier lugar, incluido el celular, y que publique aunque la Mac esté apagada. Mantener el costo cerca de cero sin romper términos de uso (Vercel Hobby no permite uso comercial). Dejar de depender de Docker en la Mac para el día a día.

## Arquitectura

| Pieza | Dónde | Costo |
|---|---|---|
| Panel (Next.js, modo `standalone`) y worker (Node + ffmpeg) | Un servidor Hetzner CX22 (2 vCPU, 4 GB, Ubuntu 24.04) con Docker Compose | ~4 €/mes |
| Entrada https | Caddy en el mismo servidor, con certificado Let's Encrypt automático para `<ip-con-guiones>.sslip.io` | 0 |
| Base de datos, login y Vault | Supabase en la nube, plan gratis (500 MB) | 0 |
| Archivos | Cloudflare R2, bucket `programador-prod` (ya existe) | 0 hasta 10 GB |
| Correo de acceso | SMTP integrado de Supabase al inicio (solo envía a correos del equipo de la organización de Supabase; basta para el dueño). Resend cuando entre más gente | 0 |
| Respaldo | `pg_dump` semanal comprimido a R2 (`backups/`) con un timer de systemd | 0 |

## Decisiones

- **Sin dominio propio:** `https://<a-b-c-d>.sslip.io`. Cambiar a un dominio después es un registro DNS más actualizar `SITE_URL`, Supabase y Meta.
- **Sin GitHub:** el código se manda desde la Mac con `rsync` (`scripts/deploy.sh`) y se construye en el servidor (`docker compose build`). No hace falta construir en la Mac.
- **Secretos:** nunca en el chat ni en git. Scripts que los piden con `read -s` y escriben `/opt/programador/env/web.env` y `worker.env` en el servidor (permisos 600). Las variables `NEXT_PUBLIC_*` se pasan en la construcción.
- **Base en la nube:**
  - Las mismas migraciones con `supabase link` y `supabase db push`; no se copia la base local.
  - Las 4 marcas se recrean con un script SQL. Las cuentas se reconectan en producción, porque los tokens no se copian.
  - En producción se cambian Auth (Site URL, URL de redirección y confirmación de correo, que ya está activa) y `allowed_emails`, con el correo real del dueño.
- **Meta:** se agregan las URL de redirección de producción (Facebook Login for Business y el login de Instagram) y el dominio de la app. Las de `localhost` se quedan para desarrollo.
- **R2:** CORS de `programador-prod` para el origen de producción.
- **Desarrollo local:** sigue igual (Docker, Supabase local y bucket `programador-dev`). Se puede apagar Docker en la Mac cuando no se desarrolla.
- **Seguridad del servidor:**
  - Solo llave SSH, sin contraseña de root.
  - Usuario `deploy`.
  - `ufw` permite solo 22, 80 y 443.
  - `unattended-upgrades` activo.
  - Panel y worker como usuario sin privilegios dentro de los contenedores.
- **Reinicio:** `restart: unless-stopped`. Los logs se ven con `docker compose logs`.

## Cambios en el código

- **Panel:**
  - `apps/web/next.config.ts` con `output: 'standalone'` y `outputFileTracingRoot` en la raíz del monorepo.
  - `@aws-sdk/client-s3` y `@aws-sdk/s3-request-presigner` como dependencias del panel (hoy dan una advertencia y `standalone` las necesita).
- **Archivos de despliegue nuevos:**
  - `deploy/web.Dockerfile`, `deploy/worker.Dockerfile` y `.dockerignore`.
  - `deploy/docker-compose.yml` y `deploy/Caddyfile`.
  - `deploy/backup.sh` y su timer de systemd.
- **Scripts en `scripts/`:** `server-bootstrap.sh`, `server-env.sh`, `deploy.sh` y `seed-brands.sql`.

## Fuera de alcance

- Dominio propio.
- CI/CD.
- Monitoreo externo.
- Correo por Resend (se hará cuando haya más gente en el equipo).
- Copiar la biblioteca de medios de desarrollo a producción.

## Verificación

1. `https://<ip>.sslip.io` abre el login desde el celular con candado.
2. Llega el correo de acceso y se entra.
3. Se crean las marcas y se conecta Freeleads (Facebook + Instagram) y Freeby (Facebook + Instagram directo).
4. Se sube una imagen y el worker la procesa.
5. Una prueba sin publicar (solo contenedor) pasa en producción.
6. El respaldo semanal corre a mano una vez y aparece en R2.
7. Se reinicia el servidor y todo vuelve solo.
