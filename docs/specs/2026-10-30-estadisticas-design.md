# Estadísticas de redes y permisos de Meta

Fecha: 2026-10-30 · Estado: aprobado por el usuario. Los anuncios siguen el Plan B (`2026-10-26-programador-meta-ads-resultados.md`), también aprobado; aquí solo se define dónde se ven.

## Objetivo

Una página **Estadísticas** en el menú, con filtros de marca, red y periodo (7, 30 o 90 días) y dos pestañas:

- **Redes:** vistas, alcance, interacciones y seguidores; curva de seguidores; mejores publicaciones con miniatura y enlace.
- **Anuncios:** gasto contra planeado, resultados, costo por resultado, alcance, clics y una fila por anuncio (datos del Plan B).

El detalle de cada publicación muestra sus números. Las estadísticas cubren **todo lo publicado en las cuentas**, salga o no de Planner.

## Datos confirmados (2026-10-30)

| Red | Por publicación | Cuenta | Origen |
|---|---|---|---|
| Instagram | `views, reach, likes, comments, shares, saved` | `followers_count`; `views, reach, total_interactions` por día | Graph API; permiso `instagram_manage_insights` (Facebook) o `instagram_business_manage_insights` (Instagram) |
| Facebook | `post_media_view, post_total_media_view_unique, post_clicks, post_reactions_by_type_total`; comentarios y compartidos como campos | `followers_count`; `page_media_view, page_post_engagements` por día | Graph API; `read_insights`. `page_impressions`, `post_impressions` y `page_fans` ya no existen |
| TikTok | `views, reach, likes, comments, shares, saves` | seguidores con historial | Zernio: `GET /analytics?platform=tiktok`, `GET /accounts/follower-stats` (verificado con una llamada real) |

- `follower_count` de Instagram no se usa: la curva sale de una foto diaria de `followers_count`, así que **empieza el día que se activa**. TikTok sí trae historial.
- Instagram guarda 90 días de datos de cuenta y puede tardar 48 h. Sin datos devuelve vacío, no cero: se guarda `null`, nunca 0.
- Las stories quedan fuera en esta fase (solo duran 24 h).
- Los `post_*` y `page_*` marcados con asterisco en la documentación de Meta (`post_clicks`, `page_post_engagements`) se validan en la primera prueba real; si Meta rechaza una métrica, se omite esa y se guardan las demás.

## Retención de videos, guardados y compartidos (pedido del usuario)

- **Guardados y compartidos** se muestran como números propios: en los totales de la página, en cada publicación del listado y en su detalle. Facebook no da guardados: aparece "—".
- **Retención**, por red, solo con lo que cada una entrega:

| Red | Curva segundo a segundo | Vista completa | Tiempo promedio |
|---|---|---|---|
| TikTok (Zernio, conexión Business) | Sí (`retentionCurve`, verificada con una llamada real) | Sí (`completionRate`) | Sí (`igReelsAvgWatchTime`, ms) |
| Instagram, reels | No confirmada: no apareció en la documentación revisada | No | Sí (`ig_reels_avg_watch_time`) |
| Facebook, videos | Por confirmar contra la documentación al construirlo | Por confirmar | Por confirmar |

- Si una red no da un dato, se muestra "—" y nunca se calcula uno aproximado.
- El detalle de un video dibuja la curva de retención cuando existe. El listado de mejores publicaciones se puede ordenar por vistas, guardados, compartidos o retención.

## Sincronización

- Job del worker cada 3 horas por cuenta activa: publicaciones de los últimos 90 días (máximo 100 por cuenta) y datos de la cuenta.
- Se guarda el último valor por publicación y una fila por día por cuenta, de modo que el historial crece aunque la red lo borre.
- **Falta de permiso no es cuenta rota:** solo el código 190 marca "Reconectar" (lo mismo que hoy). Un error de permiso o de métrica queda en `stats_error` de la cuenta y la publicación programada sigue funcionando.
- Una cuenta de TikTok ligada a dos marcas se cuenta una vez en "Todas" (por red + `external_id`).

## Permisos: una sola reconexión

Se agregan juntos los de estadísticas, anuncios y bandeja, para no reconectar dos veces:

- **Facebook Login for Business:** `instagram_manage_insights`, `read_insights`, `ads_read`, `instagram_manage_comments`, `pages_manage_engagement`, `pages_read_user_content`, `instagram_manage_messages`, `pages_messaging`.
- **Login de Instagram:** `instagram_business_manage_insights`, `instagram_business_manage_comments`, `instagram_business_manage_messages`.

Los de la bandeja se confirman contra la documentación antes de pedirlos. **Orden obligatorio:** primero se activan en la app de Meta (paso del usuario, guiado), luego se despliega el código que los pide y luego se reconectan las cuentas. Si se invierte, el inicio de sesión de Meta falla por permiso inválido. Con el modo de desarrollo y un rol en la app no debería hacer falta App Review para cuentas propias; `ads_read` se confirma en la prueba real.

## Fuera de esta fase

Stories, demografía y fuentes de tráfico de TikTok, exportar, bandeja (siguiente fase).
