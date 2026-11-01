# Traer de Notion

Cada marca puede ligar su calendario de contenidos de Notion. Un botón en el calendario abre una ventana para elegir mes y piezas, y las copia como **borradores** de Planner: todo el mes o una sola publicación. Después alguien abre el borrador, sube el archivo y da Programar. Corre al hacer clic; no hay trabajo en segundo plano.

**Solo lectura hacia Notion.** Los clientes ven ese calendario: el cliente de API únicamente consulta (`GET /databases/{id}`, `GET /data_sources/{id}`, `POST /data_sources/{id}/query`, que es una lectura, `GET /pages/{id}` y `GET /blocks/{id}/children`).

## Fuente

- API REST oficial, `Notion-Version: 2026-03-11`. Desde 2025 las consultas van por data source: se lee `GET /v1/databases/{id}`, se usa su primer `data_sources[]`, sus columnas salen de `GET /v1/data_sources/{id}` y se consulta `POST /v1/data_sources/{id}/query`, paginando.
- Pausa de 350 ms entre llamadas (Notion permite unas 3 por segundo); ante 429 o 529 respeta `Retry-After`, hasta 3 reintentos.
- Base de SEAL: `3e595835-91a0-4a04-a7e1-188e836e5659`.

## Columnas

Cada calendario puede ser distinto. Los nombres se comparan sin emojis, acentos ni mayúsculas.

| Dato | Cómo se encuentra | Si falta |
|---|---|---|
| Nombre | la columna de tipo título, se llame como se llame | "Pieza sin nombre" en la lista |
| Fecha | la de tipo fecha llamada Fecha; si no, la única de tipo fecha | no se puede ligar: se explica, igual si hay varias y ninguna es Fecha |
| Estado | por nombre; select o status | nada cuenta como publicado |
| Formato | por nombre; select, multi-select (la primera) o status | borrador sin destinos |
| Plataforma | por nombre; multi-select, select o status | borrador sin destinos |

## Reglas

| Dato de Notion | En Planner |
|---|---|
| Fecha hoy o después (zona de la marca), Estado distinto de Publicado | se puede traer |
| Fecha pasada, o Estado Publicado | se lista desactivada y con el motivo: un borrador en el pasado no sirve |
| Sin Fecha | no pertenece a ningún mes: no se lista |
| Solo fecha | 10:00 hora de la marca |
| Fecha con hora | tal cual; sin desfase, en su `time_zone` o la de la marca |
| Reel, Cápsula Alexis / Carrusel / Stories / Post estático / Video largo | reel / carrusel / story / imagen / video, por red con `formatFor` |
| Instagram; Facebook + TikTok | cuentas activas de la marca en esas redes; YouTube se ignora |
| `## ✅ Caption final`, si no `## 📝 Caption IG (SEO)`, si no vacío | `base_caption` |
| Pieza | `posts.title` |

- Una red que no admite el formato se deja fuera. Sin cuentas que coincidan, o sin Formato reconocible, el borrador se crea sin destinos: `save_post_draft` lo permite y `schedule_post` exige elegir cuenta.
- El mes es el de la fecha en la zona de la marca; la consulta pide un día de margen a cada lado y el corte exacto se hace aquí. Un calendario sin esas secciones de caption da borradores con caption vacío.
- Una sección de caption termina en el siguiente encabezado de nivel igual o mayor, o en un divisor: mejor un caption corto que publicar notas internas.
- Sin medios: los borradores lo permiten.

## Reimportar

`import_notion_draft` (SQL, una transacción) usa `save_post_draft` y decide por pieza:

| Caso | Resultado | Se cuenta como |
|---|---|---|
| No existe | crea | nueva |
| Algún destino no es borrador | no toca | omitida |
| `updated_at > notion_synced_at` (se editó en Planner) | no toca | omitida |
| Texto, nombre, fecha y destinos iguales | no toca | omitida (sin cambios) |
| Lo demás | actualiza | actualizada |

Toda edición en Planner pasa por `save_post_draft` o por un `update` de `posts`, y el trigger mueve `updated_at`. Al sincronizar, ambas columnas quedan con el mismo `now()` de la transacción. Nunca se borra nada: una pieza que desaparece de Notion deja su borrador. Un borrador que se borra en Planner vuelve a crearse al traer de nuevo.

Un borrador con fecha no se publica solo: `claim_due_targets` y `expire_overdue_targets` solo miran destinos programados, por aprobar o publicando.

La lista también lo adelanta sin leer cuerpos: "Ya importada" (se puede volver a traer), y desactivadas "Editada en Planner", el estado de lo que ya no es borrador (Programada, Publicada…), "Fecha pasada" y "Publicada en Notion".

## Seguridad

Las acciones reciben marca, mes e ids de página, y comprueban que es alguien del equipo. El servidor vuelve a consultar el mes de **ese** calendario: un id que no aparece ahí, o una pieza que ya es pasada o publicada, no se lee ni se guarda y cuenta como "ya no disponible". Los cuerpos se leen solo de las piezas que se traen. El token solo vive en el servidor.

Al traer se revisan además los borradores por salir de ese mes cuya pieza ya no está en él (hasta 30): si su fecha en Notion pasó, el resultado lo avisa.

## Datos

- `brands.notion_calendar_id`: el equipo lo lee, no lo escribe (permisos por columna). Lo escribe una acción de servidor con service role, después de revisar que es del equipo. Sin migración nueva: el nombre del calendario no se guarda.
- `posts.title`, `posts.notion_page_id` (único por marca), `posts.notion_synced_at`: solo los escribe la RPC.

## Interfaz

- **Marca → "Calendario de Notion"**: pegar el enlace de la base o su id (de un enlace se toma la ruta, no el `?v=` de la vista). Se valida leyéndolo con la integración antes de guardar; un 404 explica cómo compartirlo en Conexiones. Se puede cambiar o quitar; quitarlo deja los borradores ya traídos y, al ligarlo de nuevo, se reconocen.
- **"Traer de Notion"** aparece en el calendario si existe `NOTION_TOKEN` y alguna marca tiene calendario. Abre una ventana con la marca (en "Todas las marcas", un selector solo con las ligadas; una marca filtrada sin calendario ve un enlace para ligarlo), el mes visible y las piezas: casilla, fecha, formato, nombre, estado en Notion y etiqueta. "Todo el mes" marca todo lo que se puede traer y "Traer N" lo importa. Resultado: "N nuevas, M actualizadas, K omitidas" con el desglose.
- Con caption vacío, las tarjetas del calendario, Hoy y Pendientes muestran la Pieza. El editor y el detalle muestran la Pieza y "Ver en Notion".

## Puesta en marcha

1. En Notion: Ajustes → Conexiones → Desarrollar o administrar integraciones → nueva integración interna, solo con capacidad "Leer contenido". Copiar el token.
2. En el "📋 Calendario de Contenidos": menú `…` → Conexiones → agregar esa integración.
3. `scripts/notion-key.sh <ip-del-servidor>` guarda el token en `apps/web/.env.local` y en el servidor, y recrea web.
4. En la página de cada marca, "Calendario de Notion": pegar el enlace. Cada calendario se comparte con la misma integración (paso 2).
