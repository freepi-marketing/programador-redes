# TikTok en el panel vía Zernio

TikTok se programa desde el mismo editor que Instagram y Facebook. Por dentro, el worker publica con la API de Zernio (https://zernio.com/api/v1) mientras no tengamos app propia aprobada por TikTok. Después se cambia el motor sin tocar el panel.

## Cuentas

- La llave de API de Zernio (`sk_…` o `zrk_…`) vive en `ZERNIO_API_KEY` del panel (local y servidor), puesta con `scripts/zernio-key.sh` (pide la llave con `read -s`). Nunca en chat ni git.
- Página de marca: botón **Conectar TikTok** (solo si hay llave) → `/brands/[id]/connect/tiktok` lista las cuentas TikTok activas de Zernio (`GET /accounts?platform=tiktok`). Las que ya están ligadas a otra marca se marcan.
- Al conectar se crea `social_accounts` con `network='tiktok'`, `external_id` = `_id` de Zernio, `display_name` = `@username`, `meta = { via: 'zernio', username }`, y como token se guarda en Vault la llave de Zernio. El loader del worker no cambia.
- En la lista de cuentas se lee "TikTok · vía Zernio".

## Editor

- Tipos: Video y Reel → formato `video`; Imagen y Carrusel → `photo_carousel`.
- Reglas: video 3 s–10 min, mp4/mov/webm, hasta 4 GB, aviso si no es 9:16, texto hasta 2,200. Fotos 1–35 imágenes JPG/PNG/WebP de hasta 20 MB, sin mezclar video, texto hasta 4,000, aviso si no es 9:16.
- Con una cuenta TikTok elegida aparece **Opciones de TikTok**: quién lo ve (Todos, Amigos, Seguidores, Solo yo), comentarios, dúo y stitch (estos dos solo en video). Por defecto: Todos y todo permitido. Se guardan en `post_targets.options.tiktok`.
- Vista previa: la genérica del panel con el ícono de TikTok (sin vista previa propia en esta fase).

## Publicación

- Paso 1: punto sin retorno (`commit`) con una llave de idempotencia nueva en el checkpoint.
- Paso 2: `POST /posts` con `Idempotency-Key`, `publishNow: true`, `mediaItems` con las URL firmadas de R2 y `tiktokSettings` (incluye `content_preview_confirmed` y `express_consent_given`). En fotos, `content` es el título (primera línea, 90 caracteres, sin hashtags ni links) y el texto completo va en `description`.
- Un reintento con la misma llave devuelve la publicación original, así que los fallos de red tras el commit se reintentan sin duplicar.
- Errores: 401/403 → cuenta; 400/409/422 → contenido; 429/5xx/red → transitorio. Si Zernio responde que la publicación falló, se deshace el commit (`notApplied`) para que el reintento use una llave nueva.
- Tras publicar, TikTok tarda en dar el link: el worker consulta `GET /posts/{id}` cada minuto hasta 20 veces; si no llega, marca publicado sin link.

## Fuera de esta fase

Estadísticas de TikTok, vista previa propia, integración directa con la API de TikTok.
