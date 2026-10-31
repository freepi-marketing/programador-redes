# Traer de Notion

Un botón en el calendario copia las piezas del calendario de contenidos de SEAL en Notion como **borradores** de Planner. Después alguien abre el borrador, sube el archivo y da Programar. Corre al hacer clic; no hay trabajo en segundo plano.

**Solo lectura hacia Notion.** Los clientes ven ese calendario: el cliente de API únicamente consulta (`GET /databases`, `POST /data_sources/{id}/query`, que es una lectura, y `GET /blocks/{id}/children`).

## Fuente

- API REST oficial, `Notion-Version: 2026-03-11`. Desde 2025 las consultas van por data source: se lee `GET /v1/databases/{id}`, se usa su primer `data_sources[]` y se consulta `POST /v1/data_sources/{id}/query`.
- Pausa de 350 ms entre llamadas (Notion permite unas 3 por segundo); ante 429 o 529 respeta `Retry-After`, hasta 3 reintentos.
- Base de SEAL: `3e595835-91a0-4a04-a7e1-188e836e5659`.

## Reglas

| Dato de Notion | En Planner |
|---|---|
| Fecha hoy o después (zona de la marca), Estado distinto de Publicado | se importa |
| Sin Fecha | se omite y se cuenta |
| Solo fecha | 10:00 hora de la marca |
| Fecha con hora | tal cual; sin desfase, en su `time_zone` o la de la marca |
| Reel, Cápsula Alexis / Carrusel / Stories / Post estático / Video largo | reel / carrusel / story / imagen / video, por red con `formatFor` |
| Instagram; Facebook + TikTok | cuentas activas de la marca en esas redes; YouTube se ignora |
| `## ✅ Caption final`, si no `## 📝 Caption IG (SEO)`, si no vacío | `base_caption` |
| Pieza | `posts.title` |

- Una red que no admite el formato se deja fuera. Sin cuentas que coincidan, o sin Formato reconocible, el borrador se crea sin destinos: `save_post_draft` lo permite y `schedule_post` exige elegir cuenta.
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

## Datos

- `brands.notion_calendar_id`: el equipo lo lee, no lo escribe (se ajustan los permisos por columna).
- `posts.title`, `posts.notion_page_id` (único por marca), `posts.notion_synced_at`: solo los escribe la RPC.

## Interfaz

- "Traer de Notion" aparece en el calendario con una marca filtrada que tenga `notion_calendar_id` y si existe `NOTION_TOKEN`. Resultado: "N nuevas, M actualizadas, K omitidas" con el desglose.
- Con caption vacío, las tarjetas del calendario, Hoy y Pendientes muestran la Pieza. El editor y el detalle muestran la Pieza y "Ver en Notion".

## Puesta en marcha

1. En Notion: Ajustes → Conexiones → Desarrollar o administrar integraciones → nueva integración interna, solo con capacidad "Leer contenido". Copiar el token.
2. En el "📋 Calendario de Contenidos": menú `…` → Conexiones → agregar esa integración.
3. `scripts/notion-key.sh <ip-del-servidor>` guarda el token en `apps/web/.env.local` y en el servidor, y recrea web.
4. Con la migración aplicada, ligar la marca (local con `psql`, en producción desde el editor SQL de Supabase):

   ```sql
   update public.brands set notion_calendar_id = '3e595835-91a0-4a04-a7e1-188e836e5659' where name = 'SEAL Internacional';
   ```

   Usar el nombre exacto de la marca; debe responder `UPDATE 1`.
