# Bandeja de comentarios

Fecha: 2026-10-31. Aprobado por el usuario.

## Alcance

Comentarios de Instagram y Facebook de todas las marcas en un solo lugar: leerlos y responderlos desde `/bandeja`.
TikTok por Zernio, solo si la cuenta lo permite (add-on Inbox y conexión TikTok for Business).
Fuera de esta fase: mensajes directos, ocultar o borrar comentarios, respuestas automáticas.

La app sigue en modo Development de Meta: sin webhooks, se consulta.

## Datos

- `post_comments`: un comentario por cuenta (`social_account_id` + `external_comment_id` únicos), FK compuesta con la marca.
  `status`: `new`, `read`, `answered`. El equipo lee; solo cambia `new` a `read` con la RPC `mark_comment_read`.
  Lo demás lo escribe el service role. Nada se borra: si un comentario desaparece de la red, la fila se queda.
- `comment_posts`: por publicación, el último conteo leído (`seen_count`) y caption, miniatura y enlace.
  Tabla aparte de `post_stats` a propósito: no mete filas sin métricas en estadísticas, y en TikTok el id de la
  bandeja de Zernio no está confirmado como el mismo de analytics. Se refresca en cada lectura, así que sus
  miniaturas vencen menos que las de `post_stats`.
- `social_accounts.comments_synced_at`, `comments_error`.
- `post_comments.notified_at`: para el futuro notificador de Telegram, `notified_at is null and not is_own` es lo pendiente.
- `post_comments.reply_claimed_at`: reserva de dos minutos para que dos envíos no salgan dobles.

## Sincronización (`sync-comments`)

La cuota de lectura es la misma de publicar: primero no gastar.

1. Cada 5 minutos, en segundo plano. Solo cuentas activas sin leer en 15 minutos, hasta 10 por corrida.
2. Las filas con la misma red y `external_id` (una cuenta en dos marcas) se leen una vez: la más vieja es la canónica, y una fila nueva no la cambia.
3. Por cuenta, publicaciones de los últimos 90 días (hasta 100) con su conteo: una o dos llamadas, cuatro como tope.
4. Ya leídas, solo se piden comentarios donde el conteo cambió, hasta 30 publicaciones por corrida, las más nuevas primero. El conteo solo avanza tras una lectura exitosa.
5. Publicación nunca leída (`comments_read_at` null) con comentarios: primera lectura, hasta 10 por cuenta y corrida, las más nuevas primero. Con 0 comentarios queda leída sin llamada.
6. Con uso de Meta sobre 75 % o un límite, `quota_high_until` pausa una hora las lecturas de estadísticas y comentarios; publicar no lo mira.

Facebook usa `comments.filter(stream).summary(true).limit(0)` porque con `toplevel` el total no cuenta respuestas
y una respuesta nueva pasaría sin verse. `comments_count` de Instagram ya las incluye.

Fuera de alcance: un comentario en una publicación de más de 90 días no se ve, y tampoco los comentarios en anuncios
de publicaciones ocultas (dark posts), que no salen en `/media` ni en `published_posts`.

Primera lectura: lo de más de 48 h entra como `read` y avisado. En el primer llenado de la cuenta todo entra con `notified_at`;
después, solo lo viejo. Los comentarios propios entran como `read` y notificados. Releer no cambia `status`.

Errores: límite de Meta (o uso sobre 75 %) detiene la cuenta; solo `isMetaTokenError` pide reconectar y con el guard
de `access_token_secret_id`; lo demás queda en `comments_error` sanitizado. Nunca se registra el texto de un comentario
ni un token. Nada de esto toca publicaciones.

## Responder

Solo por acción de una persona; nada responde solo. La acción de servidor valida equipo con RLS, lee el token con
service role, reserva el comentario, envía, guarda la respuesta con `is_own` y marca el comentario como `answered` con
`replied_by`. Si el resultado es ambiguo (timeout, 5xx) la reserva se queda y se pide revisar en la red antes de
reintentar. Si salió pero no se guardó, se avisa: aparecerá en la siguiente sincronización.

Instagram: las respuestas a una respuesta se envían al comentario principal, como dice Meta.

Límites de texto: Instagram 2200, Facebook 8000, TikTok 150. Ninguno aparece en la documentación oficial que se revisó;
son valores conservadores y la red tiene la última palabra.

## Interfaz

`/bandeja` en el menú con contador de nuevos; en celular, enlace desde Marcas como Estadísticas.
Hilos por comentario principal con sus respuestas debajo, los más recientes primero. Filtros de marca, red y estado
(Nuevos, Todos, Respondidos). Miniatura, caption, enlace, autor, texto, hora, responder y "Marcar como leído".
Sin `from` en Facebook se muestra "Alguien en Facebook". El texto se pinta como texto, nunca como HTML.
