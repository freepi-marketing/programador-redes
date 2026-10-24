# Programador de redes sociales (reemplazo de Metricool) — Diseño

**Fecha:** 2026-10-23
**Estado:** Diseño aprobado, pendiente de plan de implementación

## 1. Objetivo

Herramienta interna para programar y publicar contenido de varias marcas/clientes (Freeleads, SEAL Internacional, Freepi, Freeby) en Instagram, Facebook, TikTok y YouTube, incluyendo stories, desde un solo panel. Reemplaza Metricool.

Visión a futuro: integrarse como módulo del CRM Freeleads. Por eso la lógica de publicación vive en un paquete aislado (`packages/publishers`) que se puede llevar tal cual.

## 2. Decisiones tomadas

| Decisión | Elección | Motivo |
|---|---|---|
| Usuario inicial | Interno (equipo de la agencia) | Arranca como herramienta propia |
| "Marcas" | Multi-cliente: cada marca agrupa sus cuentas | Igual que Metricool |
| Motor de publicación | Integraciones nativas directas (Meta Graph API, TikTok Content Posting API, YouTube Data API v3) | Control total, sin costo por cuenta, listo para Freeleads |
| Stack | Next.js + Supabase (plan gratis) | Login, Postgres y Vault incluidos |
| Medios | Cloudflare R2 (S3-compatible), no Supabase Storage | El plan gratis de Supabase limita a 50 MB por archivo y 1 GB en total; R2 da 10 GB gratis y no cobra la descarga (decidido 2026-10-24) |
| Notificaciones | Bot de Telegram | Avisos inmediatos en el celular, con botón de reintentar |
| Acceso de Claude | Servidor MCP propio, solo para Claude Code, con API key | Claude puede subir medios, crear y programar; v1 sin OAuth |
| Lo que crea Claude | Queda "por aprobar" (autoaprobación opcional por marca) | Nada sale publicado sin que una persona lo vea |

## 3. Alcance v1

### Marcas
Cada marca tiene nombre, logo, color, zona horaria y sus cuentas conectadas: página de Facebook, cuenta de Instagram Business/Creator (vinculada a la página), cuenta de TikTok y canal de YouTube. Una marca puede tener más de una cuenta por red.

### Formatos

| Red | Formatos |
|---|---|
| Instagram | Post (imagen), carrusel (2–10 imágenes/videos), reel, story (imagen o video) |
| Facebook (página) | Post (texto/imagen/video), reel, story (imagen o video) |
| TikTok | Video, carrusel de fotos |
| YouTube | Video, Short |

### Flujo
1. Se suben los medios a la biblioteca de la marca. Al subir se miden tipo, ancho, alto, duración y peso.
2. Se crea una publicación: se eligen marca, cuentas/redes y formato por red, un caption base y ajustes por red (caption propio, portada, título y descripción de YouTube, privacidad e interruptores de TikTok).
3. Se programa en una fecha/hora (en la zona horaria de la marca) o se publica de inmediato.
4. Se ve el estado de cada red: `borrador` → (`por aprobar`, solo si la creó Claude) → `programada` → `publicando` → `publicada` | `falló` | `vencida`.

Claude puede hacer este mismo flujo desde Claude Code a través del servidor MCP (sección 10).

### Calendario
- Vista mensual y semanal, filtrada por marca o "todas las marcas" (cada marca con su color).
- Arrastrar para reprogramar, sin permitir fechas pasadas.
- Al hacer clic en un evento se ve la vista previa, el estado por red y el link publicado.

### Fuera de alcance v1
Analíticas, inbox de comentarios/DMs, flujo de aprobación de clientes, generación de captions con IA, LinkedIn/X/Pinterest, stickers en stories (las APIs no lo permiten), stories de TikTok (la API no lo permite) y multi-tenant para clientes externos.

## 4. Restricciones de las plataformas

- **Meta (IG/FB):** en modo desarrollo, la app puede publicar en las páginas/cuentas que administran usuarios con rol en la app. Alcanza para uso interno sin App Review. La App Review (`instagram_content_publish`, `pages_manage_posts`, etc.) más la verificación del negocio solo se necesitan para abrirla a terceros.
- **TikTok:** sin auditoría, todo se publica como `SELF_ONLY` (privado) y con máximo 5 usuarios. **Hay que solicitar la auditoría desde la semana 1.** La auditoría exige que la UI muestre: el nombre y avatar de la cuenta, un selector de privacidad con las opciones que devuelve `creator_info`, interruptores de comentarios/dúo/stitch (deshabilitados si la cuenta los tiene apagados) y la declaración de contenido comercial (marca propia / contenido pagado).
- **YouTube:** con un proyecto OAuth sin verificar, los videos quedan privados. Se necesita la verificación de Google OAuth y la auditoría de la API. La cuota por defecto es de 10,000 unidades al día y una subida cuesta ~1,600, o sea **~6 subidas al día en total**. El aumento de cuota se pide junto con la auditoría.
- **Instagram:** máximo 100 publicaciones por API cada 24 h por cuenta. Meta descarga el medio desde una URL pública.
- **Stories:** IG y FB las aceptan por API, pero sin stickers, menciones interactivas ni links.

## 5. Arquitectura

```
┌───────────────┐      ┌─────────────────────────┐      ┌──────────────────────┐
│  apps/web     │      │  Supabase               │      │  apps/worker (Node)  │
│  Next.js      │◄────►│  Postgres + Auth        │◄────►│  ciclo cada minuto,  │
│  (Vercel)     │      │  (medios en R2)         │      │  publica trabajos    │
│               │      │  Vault (tokens)         │      │  (Railway)           │
└───────┬───────┘      └─────────────────────────┘      └──────────┬───────────┘
        │ webhook Telegram                                          │
        ▼                                                           ▼
   Bot de Telegram ◄──────────── avisos ─────────────── packages/publishers
                                                   (meta-ig · meta-fb · tiktok · youtube)
```

### Monorepo (pnpm workspaces)
- **`apps/web`:** Next.js (App Router) en Vercel. Panel, calendario, biblioteca de medios, flujos OAuth de cada red, webhook del bot de Telegram y servidor MCP para Claude (`/api/mcp`). No publica directo: solo escribe `posts`/`post_targets`.
- **`apps/worker`:** proceso Node de larga duración en Railway. Cada minuto toma los `post_targets` que ya tocan y los ejecuta con su adaptador. También refresca los tokens que están por vencer. Va separado de Vercel porque las subidas de videos grandes a YouTube/TikTok superan los límites de tiempo de una función serverless.
- **`packages/publishers`:** interfaz común, un adaptador por red y las reglas de validación. No depende de Next.js ni de Supabase, sino de interfaces inyectadas (storage, tokens).
- **`packages/db`:** esquema, migraciones de Supabase y tipos generados.

### Interfaz de publicación

```ts
interface Publisher {
  network: 'instagram' | 'facebook' | 'tiktok' | 'youtube'
  validate(target: TargetInput): Issue[]          // severity: 'error' | 'warning'
  publish(target: Target, ctx: PublishContext): Promise<PublishResult>
}

type PublishResult =
  | { kind: 'done'; externalId: string; permalink?: string }
  | { kind: 'pending'; checkpoint: Json; retryInSec: number }   // paso intermedio, se reanuda
  | { kind: 'error'; category: 'transient' | 'account' | 'content'; message: string; raw: Json }
```

`publish` es **reanudable**. Si la red publica en varios pasos, el adaptador devuelve `pending` con un checkpoint, el worker lo guarda y lo vuelve a llamar después. Ningún adaptador bloquea esperando.

### Flujos por red
- **Instagram:** se crea un contenedor (`image_url`/`video_url` con una URL firmada de R2 válida por 24 h; `media_type` = `REELS` | `STORIES` | `CAROUSEL`, con contenedores hijos en el carrusel) → se consulta `status_code` hasta `FINISHED` (pending) → `media_publish` → se obtiene el permalink.
- **Facebook:** imagen vía `/{page}/photos`; video vía `/{page}/videos`; reel vía `/{page}/video_reels` (start → upload → finish, pending mientras procesa); story vía `/{page}/photo_stories` o `/{page}/video_stories`. Se usa el token de página, que no vence si se derivó de un token de usuario de larga duración.
- **TikTok:** `creator_info/query` (al editar y justo antes de publicar) → `post/publish/video/init` con `FILE_UPLOAD` → se sube por partes desde R2 → se consulta `publish/status/fetch` (pending). Para carruseles de fotos se usa `content/init` con `PULL_FROM_URL`, lo que requiere verificar ante TikTok un dominio propio conectado al bucket de R2. El access token dura 24 h y el refresh token 365 días; el worker los refresca.
- **YouTube:** subida resumable con `videos.insert`. Si la publicación está programada, se sube por adelantado (en cuanto el trabajo está listo) con `privacyStatus: private` y `publishAt`, para que YouTube la publique a la hora. Un Short es un video vertical de ≤ 3 min; se agrega `#Shorts` al título si no lo trae.

### Modelo de datos

- **`brands`**: `id`, `name`, `logo_path`, `color`, `timezone`, `auto_approve_claude` (bool, default `false`), `created_at`.
- **`social_accounts`**: `id`, `brand_id`, `network`, `external_id`, `display_name`, `avatar_url`, `access_token_secret_id`, `refresh_token_secret_id` (referencias a Supabase Vault), `token_expires_at`, `scopes`, `status` (`active` | `needs_reconnect` | `disabled`), `meta` (jsonb: p. ej. el id de página vinculada a IG).
- **`media_assets`**: `id`, `brand_id`, `storage_path`, `kind` (`image` | `video`), `mime`, `width`, `height`, `duration_sec`, `size_bytes`, `thumbnail_path`, `probed_at`, `created_at`.
- **`posts`**: `id`, `brand_id`, `base_caption`, `scheduled_at` (timestamptz, UTC; null = borrador), `created_by`, `source` (`panel` | `claude`), `approved_by`, `approved_at`, `created_at`, `updated_at`.
- **`post_targets`**: `id`, `post_id`, `social_account_id`, `format` (`post` | `carousel` | `reel` | `story` | `video` | `short` | `photo_carousel`), `caption_override`, `options` (jsonb: título YT, privacidad TikTok, portada…), `status` (`draft` | `pending_approval` | `scheduled` | `publishing` | `published` | `failed` | `expired` | `paused`), `attempts`, `next_attempt_at`, `checkpoint` (jsonb), `external_id`, `permalink`, `last_error`, `published_at`.
- **`post_target_media`**: `post_target_id`, `media_asset_id`, `position`.
- **`publish_events`**: `id`, `post_target_id`, `attempt`, `request_summary` (jsonb), `response` (jsonb), `result_kind`, `created_at`.
- **`notification_settings`**: `user_id`, `telegram_chat_id`, `notify_on` (`failures` | `failures_and_success`), `linked_at`.
- **`api_keys`**: `id`, `user_id`, `name` (p. ej. "Claude Code – MacBook"), `key_hash` (SHA-256; la key solo se muestra una vez), `last_used_at`, `revoked_at`, `created_at`.

Las tablas usan RLS. En la v1, cualquier usuario autenticado del equipo ve todas las marcas; la columna `brand_id` deja preparado el control por marca para el futuro multi-tenant.

### Medios
- Se guardan en un bucket privado de **Cloudflare R2**: `<brandId>/<assetId>/<nombre>` para originales y `thumbs/<assetId>.jpg` para miniaturas. Hay un bucket para desarrollo y otro para producción.
- Se suben directo del navegador a R2 con **subida multiparte** (partes de 16 MB). El servidor verifica que la marca sea visible para el usuario, crea la subida y firma una URL de `PUT` por parte. El navegador sube las partes (3 a la vez, con reintentos por parte) y el servidor cierra la subida y lee el tamaño y tipo reales del objeto. Límite v1: 1 GB por archivo.
- Ni el navegador ni Claude tienen credenciales de R2: todo acceso es por URL firmada de vida corta (lectura 1 h para la web; 24 h para que Meta descargue).
- Al terminar la subida, el asset queda con `probed_at = null`. En cada ciclo, el worker toma los assets sin medir, lee los metadatos con ffprobe, genera la miniatura y llena `width`/`height`/`duration_sec`/`thumbnail_path`/`probed_at`. El editor no deja programar con un asset sin medir.

## 6. Programador (worker)

- Ciclo cada 60 s:
  `SELECT … FROM post_targets WHERE status IN ('scheduled','publishing') AND next_attempt_at <= now() FOR UPDATE SKIP LOCKED LIMIT n`.
  Al pasar a `scheduled` (al programar desde el panel o al aprobar una publicación de Claude), `next_attempt_at` = `scheduled_at` (o, en YouTube, ahora mismo, para subir por adelantado). Los targets en `pending_approval` nunca los toma el worker.
- **Aprobaciones vencidas:** en cada ciclo, los targets en `pending_approval` cuyo `scheduled_at` ya pasó se marcan `expired` y se avisa por Telegram.
- Concurrencia: hasta 4 trabajos en paralelo y 1 subida de video grande a la vez por cuenta.
- Antes de llamar a la red, si hay `external_id` o un checkpoint de un paso ya publicado, se consulta el estado en la red en lugar de volver a publicar (idempotencia). El `external_id` se guarda en cuanto la red lo devuelve.
- **Atrasos:** si el worker estuvo caído, publica lo atrasado si tiene < 2 h de retraso. Lo demás pasa a `expired` y se avisa por Telegram con los botones "Publicar ahora" / "Reprogramar".
- **Refresco de tokens:** un trabajo cada hora renueva los tokens que vencen en < 48 h (TikTok, YouTube) y revisa con una llamada barata que los tokens de Meta sigan válidos.

## 7. Validaciones

- Cada adaptador expone `validate()` con las reglas de su red y formato: tipo de archivo, peso, duración mínima y máxima, relación de aspecto, resolución, número de elementos del carrusel, largo del caption y número de hashtags.
- Se ejecuta en el editor (en vivo) y otra vez en el servidor al guardar/programar.
  - `error` bloquea la programación (p. ej. story de IG > 60 s, carrusel > 10 elementos, reel no vertical).
  - `warning` informa sin bloquear (p. ej. video 4:5 en TikTok, caption que se corta antes de "ver más").
- Al programar también se valida que la cuenta esté `active` y que su token no venza antes de `scheduled_at` sin posibilidad de refresco.
- Las reglas exactas por formato viven en `packages/publishers/<red>/rules.ts`, con un comentario que cite la documentación oficial y la fecha de revisión.

## 8. Manejo de errores

| Categoría | Ejemplos | Reacción |
|---|---|---|
| `transient` | timeout, 5xx, rate limit, medio aún procesando | Reintento con espera creciente: 1, 5, 15, 60 min; máximo 5 intentos y luego `failed` |
| `account` | token revocado/vencido, permiso retirado, cuenta deshabilitada | La cuenta pasa a `needs_reconnect`, sus trabajos pendientes pasan a `paused` y se avisa por Telegram con un link para reconectar. Al reconectar, los trabajos pausados se reprograman. |
| `content` | medio rechazado, caption inválido, violación de política | `failed` sin reintento; se guarda el mensaje de la red traducido a un texto legible |

- Cada `post_target` es independiente: si falla una red, las demás siguen.
- Cada intento queda registrado en `publish_events`.
- En el calendario, los fallos se ven en rojo con las acciones **Reintentar** y **Editar y reintentar**.

## 9. Notificaciones por Telegram

- Un bot propio (BotFather). Cada usuario lo vincula desde Ajustes: el panel genera un código de un solo uso → el usuario abre `t.me/<bot>?start=<código>` → el webhook (`apps/web/api/telegram`) guarda el `chat_id` en `notification_settings`.
- Mensajes:
  - **Falló** (siempre): marca, red, formato, hora programada, error legible y botones inline **Reintentar** · **Abrir en el panel**.
  - **Cuenta por reconectar** (siempre): marca, red y botón **Reconectar**.
  - **Vencida por atraso** (siempre): botones **Publicar ahora** · **Reprogramar**.
  - **Claude propuso una publicación** (siempre, salvo marcas con autoaprobación): marca, redes y formatos, fecha/hora en la zona de la marca, caption, miniatura del primer medio y botones **Aprobar** · **Rechazar** · **Abrir en el panel**.
  - **Publicada** (opcional, según `notify_on`): marca, red y link.
- Los botones inline mandan un `callback_query` al webhook. El webhook verifica que el `chat_id` esté vinculado y ejecuta la acción ("Reintentar" pone `next_attempt_at = now()`). El webhook valida el header `X-Telegram-Bot-Api-Secret-Token`.
- Si Telegram falla, el aviso se reintenta 3 veces y luego se registra en logs; nunca bloquea la publicación.

## 10. Acceso de Claude (servidor MCP)

Claude, desde Claude Code, puede consultar marcas y cuentas, subir medios, crear, programar, editar y cancelar publicaciones. Lo que crea queda **por aprobar** hasta que una persona lo apruebe.

### Transporte y autenticación
- Endpoint MCP remoto (Streamable HTTP) en `apps/web` → `/api/mcp`, con el SDK oficial `@modelcontextprotocol/sdk`.
- Autenticación con `Authorization: Bearer <api_key>`. Las keys se crean y revocan en Ajustes → "Acceso de Claude"; en la base solo se guarda su hash.
- Alta en Claude Code: `claude mcp add --transport http programador https://<dominio>/api/mcp --header "Authorization: Bearer <key>"`.
- Fuera de v1: OAuth para usarlo desde claude.ai web/móvil (el endpoint queda listo para agregarlo después).

### Herramientas

| Herramienta | Qué hace |
|---|---|
| `list_brands` | Marcas con zona horaria y si tienen autoaprobación |
| `list_accounts` | Cuentas conectadas de una marca, con red, nombre y estado |
| `create_media_upload` | Crea un asset y devuelve una URL firmada de subida (PUT). Claude sube el archivo local con `curl` |
| `import_media_from_url` | El servidor descarga un medio desde una URL pública y crea el asset |
| `get_media` | Estado del asset (medido o no), medidas, duración y miniatura |
| `list_media` | Biblioteca de una marca, con filtros por tipo y fecha |
| `validate_post` | Corre `validate()` de cada red sin guardar y devuelve errores/advertencias |
| `create_post` | Crea la publicación con sus targets. Si tiene `scheduled_at`, queda `pending_approval` (o `scheduled` si la marca tiene autoaprobación); si no, `draft` |
| `update_post` | Edita caption, medios, redes o fecha de una publicación no publicada. Si ya estaba aprobada, vuelve a `pending_approval` (salvo autoaprobación) |
| `cancel_post` | Cancela los targets no publicados (vuelven a `draft`) |
| `list_posts` | Publicaciones por marca, rango de fechas y estado (sirve como calendario) |
| `get_post` | Detalle con el estado por red, el link publicado y el último error |
| `get_best_slots` | Huecos libres en el calendario de una marca para un día/semana (sin analíticas en v1: solo evita choques) |

### Reglas
- **Claude no puede aprobar** sus propias publicaciones: no existe una herramienta para aprobar. Se aprueba en el panel (botón en la publicación o vista "Por aprobar") o con el botón de Telegram.
- No hay "publicar ya" por MCP. Para que algo salga de inmediato, Claude lo crea con la hora actual y una persona lo aprueba.
- Claude no puede conectar ni desconectar cuentas, ni crear o borrar marcas, ni tocar ajustes.
- Si una publicación por aprobar llega a su `scheduled_at` sin aprobar, pasa a `expired` y se avisa por Telegram con el botón **Reprogramar**.
- Todo lo que crea o edita Claude queda con `source = 'claude'` y en `publish_events`, con un evento `mcp_action` que guarda la herramienta y los argumentos.
- En el panel, las publicaciones de Claude llevan una etiqueta "Claude" y hay un filtro para verlas.
- Límite de uso: 60 llamadas por minuto por key.

## 11. Seguridad

- Tokens de redes en Supabase Vault; el worker los lee con la service role key, que solo vive en el worker y en el servidor de Next.js.
- Flujos OAuth con `state` firmado y PKCE donde la red lo soporte (TikTok, YouTube).
- Las URLs firmadas de medios duran el mínimo necesario (24 h para IG/FB).
- Login del panel con Supabase Auth (magic link), restringido a los emails del equipo por una lista permitida.

## 12. Pruebas

- **Unitarias (Vitest):** reglas de validación de cada red y formato; clasificación de errores a partir de fixtures con respuestas reales de cada API.
- **Adaptadores con APIs simuladas (MSW):** el flujo completo de cada red, incluidos los pasos reanudables (IG: contenedor → `IN_PROGRESS` → `FINISHED` → publicado) y los fallos en cada paso.
- **Worker contra Supabase local (`supabase start`):** candados con trabajos concurrentes, reintentos con espera creciente, cuentas pausadas, atrasos/vencidos e idempotencia (reintento tras publicar pero antes de guardar).
- **Webhook de Telegram:** vinculación, rechazo de `chat_id` no vinculado, botones "Reintentar", "Aprobar" y "Rechazar".
- **Servidor MCP:** cada herramienta con una key válida, revocada e inexistente; que `create_post` respete `pending_approval`/autoaprobación; que `update_post` sobre una publicación aprobada la regrese a `pending_approval`; que no se pueda tocar lo ya publicado; límite de uso.
- **Humo real antes de cada release:** con una cuenta de prueba por red, publicar y borrar un post, una story y un reel/video.

## 13. Fases de entrega

1. **Base:** monorepo, esquema, auth, marcas, conexión de cuentas de Meta, biblioteca de medios.
2. **Medios en R2 y cimientos de publicación:** biblioteca de medios sobre R2, endurecimiento del worker y la base de datos que necesita el motor de publicación (consistencia de marca, estados protegidos con RPCs, reclamo de trabajos con `SKIP LOCKED`, limpieza de Vault).
3. **Meta completo:** adaptadores de IG y FB (todos los formatos), programador del worker, calendario, Telegram, servidor MCP con flujo de aprobación. *Desde aquí reemplaza a Metricool para IG/FB, y Claude ya puede programar.*
4. **TikTok:** adaptador + UI obligatoria de la auditoría. La auditoría se solicita en la fase 1 para que esté aprobada aquí.
5. **YouTube:** adaptador con subida por adelantado y `publishAt`. La verificación de Google y el aumento de cuota se solicitan en la fase 1.

## 14. Trámites externos a iniciar ya

- Crear la app de Meta (tipo Business) y agregar al equipo con rol de desarrollador/tester.
- Crear la app de TikTok for Developers, solicitar Content Posting API y **auditoría**.
- Crear el proyecto de Google Cloud, configurar la pantalla de consentimiento OAuth y solicitar la **verificación** + auditoría/aumento de cuota de la YouTube Data API.
- Crear el bot de Telegram con BotFather.
- Crear la cuenta de Cloudflare y los buckets de R2 (desarrollo y producción) con su token de API.
