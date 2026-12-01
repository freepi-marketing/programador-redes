# Respuestas automáticas a comentarios

Fecha: 2026-12-01. Aprobado por la persona en conversación (sub-proyecto decidido el 2026-11-29 en `2026-11-18-mcp-planner.md`, sección "Comentarios, mensajes y automatizaciones").

## Objetivo

Que los comentarios repetitivos ("precio", "info", "cuánto cuesta") se respondan solos con un texto fijo de la marca, sin que nadie del equipo tenga que hacerlo, y que lo delicado o lo que ninguna regla cubre siga llegando a la Bandeja, a Telegram y a Claude como hoy.

## Decisiones

| Tema | Decisión |
| --- | --- |
| Tipo de respuesta | Solo texto fijo, de 1 a 5 variantes por regla que rotan. `{nombre}` opcional. Sin IA por ahora. |
| Alcance | Por marca, con filtros opcionales: redes, origen (todo, orgánico, anuncios) y publicaciones específicas. |
| Disparador | Palabras clave como palabra o frase completa, sin importar mayúsculas ni acentos. Opcional: largo máximo del comentario. |
| Frenos | Palabras que bloquean (por marca) e interruptor general por marca. No hay tope por hora ni límite por persona (la persona no los pidió). |
| Telegram | Lo que una regla responde (o tiene en cola) no avisa. Si la respuesta automática falla, sí avisa. El reporte semanal cuenta las respuestas automáticas. |
| Dónde se decide | En la base, al insertar el comentario (disparador). El worker solo envía. |
| Claude | Ve el estado automático en `list_comments`; no crea ni edita reglas en esta etapa. |

## Datos

### `comment_rules` (nueva)

`id`, `brand_id` (FK a marcas, borrado en cascada), `name`, `position` (orden; gana la menor), `keywords text[]` (1 a 30, guardadas normalizadas: minúsculas, sin acentos, espacios colapsados), `replies text[]` (1 a 5, cada una de 1 a 2200 caracteres), `networks text[]` (null = todas; de `instagram`, `facebook`, `tiktok`), `origin text` (`todos`, `organico`, `anuncios`), `post_keys text[]` (null = todas; `social_account_id|external_post_id`), `max_length integer` (null = sin límite), `enabled boolean`, `enabled_at timestamptz` (se renueva al activar), `next_reply integer` (para rotar variantes), `sent_count integer`, `last_sent_at timestamptz`, `created_by`, `created_at`, `updated_at`.

- Validación al guardar (función de la base, no solo en el panel): cada variante cabe en el límite de cada red a la que aplica (`COMMENT_TEXT_LIMIT`: Instagram 2200, Facebook 8000, TikTok 150). Si `networks` es null y la marca tiene TikTok, el límite es 150. Si después se conecta una red con límite menor, la variante que no quepa falla al enviarse (`failed`, con aviso) en vez de cortarse.
- RLS: el equipo lee y escribe las reglas de cualquier marca (igual que las demás tablas de marca).

### `brands` (columnas nuevas)

`auto_replies_enabled boolean not null default false`, `auto_reply_block_words text[] not null default '{}'` (normalizadas igual que las palabras clave).

### `post_comments` (columnas nuevas)

`auto_rule_id uuid` (FK a `comment_rules`, `on delete set null`), `auto_state text` (`queued`, `sending`, `sent`, `failed`, `cancelled`, `verify`), `auto_reply_text text`, `auto_error text`, `auto_queued_at timestamptz`, `auto_claimed_at timestamptz` (si se queda más de 10 minutos en `sending`, pasa a `verify`).

## Cómo decide (disparador `before insert` en `post_comments`)

Solo actúa si:
1. `is_own = false` y `status = 'new'` (la primera lectura de una cuenta, que entra como `read`, nunca se responde);
2. la marca del comentario tiene `auto_replies_enabled`;
3. el texto normalizado no contiene ninguna palabra que bloquea (como palabra o frase completa).

Entonces busca la primera regla de la marca, por `position`, que cumpla todo:
- `enabled` y `commented_at >= enabled_at` (nunca lo anterior a activarla);
- red de la cuenta en `networks` (o null);
- origen: según `comment_posts.is_ad` de esa publicación (sin fila de `comment_posts`, cuenta como orgánico);
- publicación en `post_keys` (o null);
- `max_length` null o largo del comentario menor o igual;
- alguna palabra clave aparece como palabra o frase completa en el texto normalizado (palabra completa: después de normalizar quedan solo letras, números y espacios, y se busca la palabra entre espacios; sin acentos con `unaccent`).

Si encuentra una: `auto_rule_id`, `auto_state = 'queued'`, `auto_queued_at = now()`, `auto_reply_text` = variante `replies[next_reply % n]` con `{nombre}` ya reemplazado por el nombre que muestra la Bandeja (en Instagram el usuario; en Facebook el nombre), y `next_reply` de la regla avanza. Normalizar y comparar vive en funciones de la base (`normalize_comment_text`, `match_comment_rule`) que también usa la caja de prueba del panel.

Postgres corre el disparador aunque el upsert termine en conflicto; por eso sale sin hacer nada si el comentario ya existe (una relectura no gasta variante). Si algo falla adentro, el comentario se guarda como siempre, sin respuesta automática.

## Cómo envía (worker, tarea `auto-replies`)

Cada vuelta (60 s), en segundo plano:
1. Toma hasta 10 comentarios `queued` con un `update … returning` que los pasa a `sending` (`for update skip locked`), los más viejos primero.
2. Si la marca apagó el interruptor, la regla está pausada o borrada, o el comentario lleva más de 24 h en cola: `cancelled`, el comentario sigue `new` y se avisa a Telegram como cualquier comentario.
3. Envía con `replyToComment` (la misma función de la Bandeja y de Claude: reserva, revisa si ya se respondió, guarda la respuesta como propia, marca `answered`). `replied_by` queda null y la respuesta propia se etiqueta como automática.
4. Resultado:
   - bien → `sent`; la regla suma `sent_count` y `last_sent_at`; `notified_at = now()`;
   - límite de Meta o error temporal → regresa a `queued` (se reintenta en la siguiente vuelta, respetando `quota_high_until` de la cuenta);
   - la red lo rechaza → `failed` con `auto_error`; el comentario sigue `new` y se avisa a Telegram con la nota "la respuesta automática falló";
   - no se sabe si salió → `verify`; la Bandeja pide revisar en la red; no se reintenta solo.

`replyToComment` y `sendReply` hoy viven en `apps/web` (con `server-only`). Se mueven a un paquete nuevo `packages/comments` (`@programador/comments`, depende de `@programador/db` y `@programador/publishers`) para que la web y el worker usen el mismo código. Los clientes de Graph se pasan como dependencia (la web los arma con sus variables y el worker con las suyas).

## Telegram

`notify-telegram` ignora comentarios con `auto_state` en `queued`, `sending`, `sent` o `verify`. Lo `failed` y `cancelled` avisa como siempre (con la nota si falló). El reporte semanal agrega "N respuestas automáticas" por marca.

## Panel

- **Marcas → [marca] → "Respuestas automáticas"**: interruptor general, palabras que bloquean, lista de reglas en orden (subir/bajar, activar/pausar, editar, borrar), con su conteo y última respuesta, y la **caja de prueba** (pegas un comentario, eliges red y origen, y responde qué regla aplicaría y con qué texto, o por qué no; no envía nada).
- **Editor de regla**: nombre, palabras clave (chips), variantes (contador de caracteres contra el límite más corto de las redes elegidas), redes, origen, publicaciones específicas (lista de las publicaciones recientes de la marca con comentarios), largo máximo.
- **Bandeja**: etiqueta "Respondido · automático (regla)", "Respuesta automática en camino", "La respuesta automática falló: …" o "Revisa en la red si salió"; filtro de origen nuevo "Automáticas".

## Claude

`list_comments` muestra el estado automático igual que la Bandeja. `prepare_reply` rechaza comentarios en cola o enviándose ("Una regla automática lo está respondiendo"). No hay herramientas para reglas en esta etapa.

## Errores y casos

- Cuenta en dos marcas: los comentarios se guardan una vez con la marca de la fila canónica (la más vieja); aplican las reglas de esa marca. Hoy no hay cuentas en dos marcas.
- Una regla borrada con comentarios en cola: `auto_rule_id` queda null y el worker los cancela.
- Editar una regla no cambia lo que ya está en cola (el texto se guardó al encolar).
- Nunca se registra el texto de un comentario en los registros del worker; solo ids y estados.

## Pruebas

- Base (`pnpm test:db`, nunca `db reset`): palabra completa ("info" no toca "información"), acentos y mayúsculas, frases, palabras que bloquean, interruptor, `enabled_at`, comentarios propios y `read`, filtros de red, origen, publicación y largo, orden de reglas, rotación y `{nombre}`, validación de largo por red, caja de prueba.
- Worker: envío, reintento, rechazo, `verify`, cancelación (interruptor, regla pausada o borrada, 24 h), y que Telegram no avise lo automático.
- `@programador/comments`: las pruebas que hoy tiene `reply.ts` se mueven con él.
- Panel en local: crear y ordenar reglas, caja de prueba, Bandeja con cada estado.
- Producción: una sola regla en una marca, vigilada unos días antes de activar más.

## Fuera de esta etapa

Respuestas con IA, clasificación por intención, tope por hora o por persona, mensajes directos (comentario → DM), reglas desde Claude, ocultar o borrar comentarios.
