# Comentarios de anuncios y monitor de gasto

Solo lectura en Meta para anuncios: GET y nada más. Nunca pausa ni cambia nada, y no afecta lo programado.

Una misma cuenta publicitaria (`external_id`) puede estar en varias marcas: cada llamada, total y aviso se hace una vez por `external_id`. El token sale de la fila activa más vieja; si Meta lo rechaza, esa fila pasa a `needs_reconnect` y en la misma vuelta se prueba la siguiente.

## A. Comentarios en anuncios

`sync-ad-posts` (revisa cada 5 min; cada cuenta se lee como máximo cada hora, guardado en base):

1. `/{act}/ads` con `effective_status=["ACTIVE"]`.
2. Cada 6 h, `/{act}/insights?level=ad&date_preset=last_30d`: anuncios con gasto (incluye pausados). Los que no están en caché, o llevan 24 h sin revisar, se piden con `?ids=` (50 por llamada).
3. `ad_post_links` guarda el mapeo por anuncio. Ids nulos (historias, dinámicos): `no_id`, sin aviso. Dueño sin conectar: `no_account`, visible en Estadísticas.
4. Dueño: Facebook por el prefijo `pageId_` de la historia; Instagram por `creative.instagram_user_id`. Si no viene, se prueba `/{media}?fields=owner` con las cuentas que no estén en pausa, hasta 3 medios por vuelta, lo menos revisado primero; solo vale si `owner.id` coincide y se guarda.
5. En `comment_posts`, sobre la fila canónica de la cuenta (la misma de `sync-comments`): si ya existe solo gana `is_ad`, `ad_name` y `ad_seen_at`; si no, se crea. `source_instagram_media_id` manda sobre `effective_instagram_media_id` para que un orgánico promocionado no se duplique.

`sync-comments`: además de la lista normal pide directo los conteos de lo marcado como anuncio (visto en los últimos 7 días y no presente en la lista), con `?ids=` de 50 en 50. Si Meta rechaza el lote con 100 se parte a la mitad hasta aislar el id, que descansa 24 h. Con 10/200 no se parte: se detiene y se prueba un solo id, para que uno malo no bloquee todo. Si leer los comentarios de una publicación pedida directo falla, descansa 24 h y sigue lo orgánico; solo token o límite detienen la cuenta. En publicaciones de anuncio, un comentario de más de 48 h visto por primera vez entra como leído. Con login de Instagram van de una en una, máximo 10 por vuelta, porque `ids` no está confirmado en ese host. El resto (primera lectura, conteos, respuesta, dueño) no cambia.

## B. Monitor de gasto

`sync-ad-spend` (cada 5 min; cada cuenta como máximo cada hora, guardado en base para que reiniciar no gaste): campos de la cuenta, `insights level=campaign time_increment=1` y `/campaigns`. El rango va desde lo más antiguo entre el día 1 del mes y hoy −7 en la zona de la cuenta: cubre mes, semana y los 2 días en que Meta revisa. `ad_spend_daily` se sobrescribe.

Unidades: `amount_spent`, `balance`, `spend_cap` y presupuestos vienen en la unidad mínima. Offset 1 para CLP, COP, CRC, HUF, ISK, IDR, JPY, KRW, PYG, TWD, VND; 100 para el resto (documentación de monedas de Meta). `spend` de insights ya viene en unidades mayores.

"Corriendo" = `ACTIVE` o `IN_PROCESS` (transitorio) y sin `stop_time` vencido. De corriendo a no corriendo se escribe `stopped_at`.

Tope mensual por campaña en `ad_campaign_caps`, solo por `set_ad_campaign_cap` (revisa equipo, > 0, campaña conocida; null quita).

## Avisos

| Aviso | `kind` | `entity` | `threshold` |
| --- | --- | --- | --- |
| Línea base por cuenta | `ad_baseline` | act | 0 |
| Tope de campaña | `ad_cap` | act:campaña:YYYY-MM | 80, 100 |
| Presupuesto planeado | `ad_plan_budget` | id del plan | 80, 100 |
| Problema de cuenta | `ad_account_problem` | act | account_status |
| Campaña detenida | `ad_campaign_stopped` | act:campaña | época de `stopped_at` |
| Resumen | `ad_summary` | YYYY-MM-DD:hora | 0 |

- Orden: reconexiones y publicaciones, alertas de anuncios, resumen, hitos, comentarios.
- Sin avalancha: la primera vez que se ve una cuenta ya leída, todo lo cruzado queda registrado sin enviar (`ad_baseline`).
- Si se cruzan 80 y 100 a la vez solo sale 100.
- Tope: se rearma si el tope cambió después del aviso y el gasto quedó bajo el umbral. Una revisión de Meta sola no lo rearma.
- Presupuesto planeado, con gasto de `ad_insights_totals`. Solo MXN, sin anuncios terminados hace más de 7 días. `plannedToDate` es solo del panel: con él, ir al ritmo llegaría al 100% cada día.
  - Total: 80 y 100 contra el presupuesto.
  - Diario con fin: 80 y 100 contra presupuesto × días del plan.
  - Diario sin fin: un solo aviso, umbral 120, cuando el gasto llega a 1.2 × presupuesto × días transcurridos.
  - Se rearma si el plan cambió después del aviso y quedó debajo. Se usa `budget_changed_at`, porque `updated_at` cambia con cada lectura de insights.
- Problema de cuenta: se rearma al volver a 1.
- Campaña detenida: tras 2 lecturas seguidas sin correr, una vez por transición; se ignora si pasó hace más de 3 días. Una lista de campañas vacía no cuenta como detención.
- Cuenta sin ninguna fila activa: un aviso `ad_account_disconnected`, sin entrar en resúmenes; se rearma al reconectar.
- Resumen a las 10:00 (ayer) y 18:00 (hoy) en Ciudad de México, en la zona de cada cuenta. Una vez por día y horario. Si el worker estuvo caído, sale solo dentro de las 2 horas siguientes. Datos de más de 3 h o cuenta sin lectura: se refresca, con espera máxima de 60 s; lectura compartida con el trabajo (una sola a la vez). Lo que siga viejo no se incluye y el mensaje lo dice, pero sin cifras no sale un mensaje solo para eso: el horario no se gasta y se reintenta dentro de la ventana. Se muestra la edad a partir de 90 min. Si todos tienen datos y nadie gastó, no se envía nada. Una lectura de gasto trunca no cuenta como fresca.

## Costo en Meta

Meta puede contar cada id de `ids=` como una llamada para el límite, así que se dan los dos números. Por cuenta publicitaria única y hora: 4 llamadas (cuenta, insights, campañas, anuncios activos), más 1 cada 6 h (anuncios con gasto) y, al día, 1 petición por cada 50 pausados a revisar (hasta 50 contadas). Por cuenta social con anuncios: hasta 4 peticiones por hora (lote cada 15 min), hasta 200 contadas por hora si tiene 50 publicaciones de anuncio. Dueño de Instagram sin dato en el creativo: hasta 3 medios por corrida × cuentas de Instagram conectadas, y cada medio reintenta cada 24 h. Respeta `rate_limited_until`, y pausa la cuenta 15 min si Meta avisa más de 75% de uso.

## Sin confirmar con una llamada real

`instagram_user_id` y `source_instagram_media_id` están en la documentación de AdCreative pero no se han probado: si Meta rechaza la lista se reintenta sin ellos. También falta probar `insights level=ad`, `/{media}?fields=owner` en publicaciones oscuras, `ids=` con tokens de página, y si una respuesta a un anuncio se ve desde una app en modo desarrollo.
