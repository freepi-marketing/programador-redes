# DMs automáticos en Instagram (v1)

Fecha: 2026-12-02. Aprobado en conversación sobre la base de `2026-12-01-respuestas-automaticas.md`.

## Objetivo

Enviar mensajes directos automáticos en Instagram con texto y botones de enlace (`Button Template`) cuando alguien:
1. Comenta una palabra clave en un Post o Reel (puede ir solo DM o acompañado de la respuesta pública al comentario).
2. Responde o menciona a la marca en una Historia.

## Decisiones v1

| Tema | Decisión |
| --- | --- |
| Red | Solo **Instagram** (arrancando con cuentas conectadas vía Facebook Page; cuentas con login directo usan el mismo cliente sobre `graph.instagram.com`). |
| Disparadores | 1) Comentario en Post/Reel (`Private Reply` vía `comment_id`). 2) Respuesta a Historia (`story_reply`, por palabras clave o cualquiera) y mención en Historia (`story_mention`) vía webhook de Meta. |
| Formato del DM | Texto + 1 a 3 botones con enlace (`web_url`, título hasta 20 caracteres, texto hasta 640 caracteres). Sin botones, texto simple hasta 1000 caracteres. Soporta `{nombre}` en comentarios. |
| Frenos | Comparte `brands.auto_replies_enabled`, `brands.auto_reply_block_words` y `enabled_at` (nunca responde eventos anteriores a activar la regla). |
| Dónde se decide | En la base, al insertar el comentario (`post_comments`) o el evento de historia (`ig_dm_events`). El worker solo envía. |
| Idempotencia | 1 solo envío por comentario o `external_message_id`. Reintentos ante límites de Meta; ante error ambiguo pasa a `verify` sin reenviar. |

## Datos

### `comment_rules` (columnas nuevas)

- `dm_enabled boolean not null default false`
- `dm_text text`
- `dm_buttons jsonb not null default '[]'::jsonb` (array de `{ title, url }`, 0 a 3 elementos)
- `replies` permite quedar vacío (`0..5`) cuando `dm_enabled = true`.

### `post_comments` (columnas nuevas)

- `dm_state text` (`queued`, `sending`, `sent`, `failed`, `cancelled`, `verify`), `dm_text text`, `dm_buttons jsonb`, `dm_error text`, `dm_queued_at timestamptz`, `dm_claimed_at timestamptz`, `dm_sent_at timestamptz`.

### `ig_story_rules` (nueva)

- Reglas por marca para `trigger_type` en `('story_reply', 'story_mention')`: `name`, `position`, `keywords` (`null` = cualquiera; siempre `null` en `story_mention`), `dm_text`, `dm_buttons`, `enabled`, `enabled_at`, `sent_count`, `last_sent_at`.

### `ig_dm_events` (nueva)

- Eventos entrantes del webhook de Meta (`story_reply` y `story_mention`), únicos por `(social_account_id, external_message_id)`, con el mismo ciclo de estado `dm_state` que `post_comments`.

## Webhook de Meta

- Ruta `GET/POST /api/webhooks/meta` (sin sesión de usuario):
  - `GET`: responde al reto `hub.challenge` verificando `META_WEBHOOK_VERIFY_TOKEN`.
  - `POST`: valida `X-Hub-Signature-256` con `META_APP_SECRET`, extrae `story_reply` y `story_mention` ignorando ecos y mensajes normales, y guarda en `ig_dm_events` (idempotente).

## Worker (`auto-dms`)

Cada vuelta, en segundo plano:
1. `sendCommentDms`: reclama con `claim_comment_dms`, envía `POST /{ig-user-id}/messages` con `recipient: { comment_id }` y cierra con `finish_comment_dm`.
2. `sendStoryDms`: reclama con `claim_story_dms`, envía `POST /{ig-user-id}/messages` con `recipient: { id: sender_igsid }` y cierra con `finish_story_dm`.

## Fuera de v1 (v2)

Verificación de seguidor (*Follower Gate*), `Generic Template` con imagen/carrusel, DM directo por palabra clave, Ice Breakers, Facebook Messenger y creación/edición de reglas desde Claude MCP.
