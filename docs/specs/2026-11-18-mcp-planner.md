# Claude en el Planner (servidor MCP) y eliminación de publicaciones

Paso 0 de la ampliación del Planner. Después vienen Mercado Libre, Brevo, TikTok Shop, escritura en comercio y el agente de Telegram, cada uno con su propio diseño. Este paso es la base: cada uno de ellos agrega sus acciones a este servidor.

## Objetivo

Pedirle a Claude, desde la app del celular, la de escritorio o Claude Code, cosas como "organiza mis publicaciones de hoy", "publica esto", "¿cómo va tal publicación?" o "¿ya está activa tal pauta?". El Planner las ejecuta con los mismos permisos y reglas que el panel.

También entra aquí la eliminación que falta en el panel: borrar programadas, borrar publicadas por red, borrar varias a la vez y una papelera.

## Decisiones

| Tema | Decisión | Por qué |
| --- | --- | --- |
| Dónde vive | Ruta `/api/mcp` en `apps/web` (Streamable HTTP, `@modelcontextprotocol/sdk`) | Reutiliza consultas, validaciones y reglas por red. Se despliega con `deploy.sh`. Es lo que decía el diseño de octubre (sección 10). |
| Login | Supabase como servidor OAuth 2.1, con registro dinámico de clientes | Es el único camino para la app del celular y claude.ai. El token es de la persona, así que RLS aplica igual que en el panel. |
| Publicar desde el chat | "Preparar y confirmar" (abajo) | Tu "sí" en la conversación es la aprobación. Nada sale sin dos pasos. |
| Lo que Claude crea sin confirmar | Borrador, `source = 'claude'` | La regla de "por aprobar" de la base sigue igual. |
| Números de lo eliminado | Se quedan en Estadísticas, marcados "eliminada" | Los reportes entregados no cambian. |
| Llamadas a las redes para borrar | Las hace el worker, no la web | Igual que publicar: tokens, límites y reintentos en un solo lugar. |

Reemplaza a la sección 10 del diseño de octubre en: OAuth en vez de API key, "publicar ya" sí existe (con confirmación) y aprobar sí existe (con confirmación). `api_keys` se queda sin usar. Si OAuth falla en Claude Code, se puede usar como respaldo solo ahí.

## Login (OAuth)

1. En el panel de Supabase se activa el servidor OAuth y "Allow Dynamic OAuth Apps".
2. El Planner publica `/.well-known/oauth-protected-resource`, que apunta al servidor de autorización de Supabase del proyecto.
3. El Planner tiene una pantalla de autorización (`/oauth/consent`): pide login si no hay sesión y muestra "Claude quiere acceder al Planner con tu cuenta" con Permitir y Rechazar. La lista de correos permitidos (`allowed_emails`) aplica igual.
4. `/api/mcp` responde 401 con `WWW-Authenticate` si no hay token. Con token, lo valida contra Supabase y crea el cliente con ese token, sin service role.

Plan B si el registro dinámico falla en claude.ai: registrar el cliente a mano en Supabase y poner Client ID y Secret en los ajustes avanzados del conector.

Lo que se confirma en la etapa 0a (no está probado): los nombres exactos de las llamadas de Supabase para la pantalla de autorización, la vida del token y la renovación, y que la app del celular complete el flujo.

## Acciones

Los nombres son los de las herramientas MCP. Las descripciones van en español y dicen cuándo usar cada una.

### Consultar

| Herramienta | Qué hace |
| --- | --- |
| `list_brands` | Marcas con sus cuentas conectadas y su estado (activa, por reconectar) |
| `get_agenda` | Publicaciones de un día o rango, por marca o todas, con estado por red y lo que falta (texto, archivo, aprobación) |
| `get_post` | Detalle de una publicación: texto, archivos, destinos, estado y números por red |
| `list_pending` | Por aprobar, fallidas, por revisar y cuentas por reconectar |
| `get_pautas` | Pautas y anuncios: activo o pausado, gasto, resultados y fechas |
| `search_media` | Biblioteca de la marca: nombre, tipo, si ya está listo y miniatura |
| `list_campaigns` | Campañas de contenido de la marca |
| `list_trash` | Lo que está en la papelera |

### Crear y acomodar (sin confirmación)

| Herramienta | Qué hace |
| --- | --- |
| `create_draft` | Crea un borrador con destinos, texto y archivos de la biblioteca. Corre las mismas validaciones que el panel y devuelve los avisos. |
| `import_media_from_url` | Trae un archivo desde un enlace público (por ejemplo Drive compartido) a la biblioteca |
| `update_draft` | Edita un borrador. Si está programado, responde que hay que usar `prepare_reschedule` o desprogramar. |
| `move_draft` | Cambia la fecha de un borrador |
| `trash_draft` | Manda un borrador a la papelera |
| `restore_from_trash` | Restaura como borrador |

"Organiza mi día" no es una herramienta: Claude usa `get_agenda`, propone un acomodo y, para lo que ya está programado, usa las de confirmación.

### Con confirmación

| Preparar | Qué deja listo |
| --- | --- |
| `prepare_schedule` | Programar (borrador → programada) en una fecha |
| `prepare_publish_now` | Salir en la siguiente vuelta del worker |
| `prepare_reschedule` | Cambiar fecha u hora de algo programado |
| `prepare_unschedule` | Desprogramar (vuelve a borrador) |
| `prepare_approve` | Aprobar algo "por aprobar" |
| `prepare_trash` | Mandar a la papelera algo programado, o varias publicaciones a la vez |
| `prepare_remove_from_network` | Eliminar una publicación ya publicada de una o varias redes |

Y una sola para ejecutar: `confirm(confirmation_id)`.

## Preparar y confirmar

1. `prepare_*` valida todo (las mismas reglas que el panel) sin cambiar nada. Guarda en `claude_confirmations` la acción, los argumentos exactos y una huella del estado actual de la publicación (`updated_at` y estado de cada destino). Devuelve el resumen en texto (marca, redes, fecha en la zona de la marca, texto, archivos) y el `confirmation_id`.
2. La descripción de la herramienta le dice a Claude que muestre el resumen tal cual y espere un sí explícito.
3. `confirm` ejecuta en una función de la base que, en una sola transacción, revisa:
   - que la confirmación sea de quien llama, no tenga más de 10 minutos y no se haya usado;
   - que la huella siga igual (si alguien editó la publicación, falla con "cambió desde que se preparó; vuelve a prepararla");
   - y entonces la marca como usada y hace el cambio.
4. Programar o publicar ya desde una confirmación programa y aprueba en el mismo paso (`approved_by` = quien confirmó). Por eso no pasa por Pendientes.
5. Las herramientas `prepare_*` y `confirm` llevan `destructiveHint: true`, para que la app de Claude muestre su propio aviso de permiso.

Límite conocido: el servidor garantiza que se ejecuta lo mismo que se preparó y que hubo dos pasos. No puede comprobar que la persona escribió el sí. Si en la app se elige "permitir siempre" para estas herramientas, queda solo la regla que sigue Claude. Un freno que no dependa de Claude (botón en Telegram o en el panel) queda para después.

## Registro de actividad

`claude_actions`: `id`, `user_id`, `tool`, `brand_id` (nullable), `entity` (texto, por ejemplo el id de la publicación), `args` (jsonb, sin tokens ni URLs firmadas), `result` (`ok`, `error`, `rejected`), `error`, `created_at`. No tiene llaves foráneas con borrado en cascada hacia publicaciones: sobrevive a la papelera.

Se escribe una fila por cada llamada a una herramienta que cambia algo, incluidas `prepare_*` y `confirm`. Las consultas no se registran. En el panel, en Cuenta, se ve como "Actividad de Claude" (últimos 30 días).

## Eliminación

### Estados nuevos

- `posts.deleted_at`, `posts.deleted_by`: la publicación está en la papelera. Las vistas del calendario, Hoy y Pendientes la excluyen.
- `target_status` suma `removing` (el worker la está borrando en la red) y `removed` (eliminada). `post_targets` suma `removed_at` y `removed_mode` (`api` o `manual`).
- `post_stats.removed_at`: se llena al quedar `removed` el destino que corresponde (misma cuenta y `external_post_id`). Estadísticas la sigue contando y la muestra con la etiqueta "eliminada".

### Funciones de base

- `trash_post(p_post_id)`: si algún destino está `publishing` o `removing`, falla. Si hay destinos programados o por aprobar, los desprograma. Luego llena `deleted_at`. Todo en una transacción, para que el worker no la tome a la mitad.
- `restore_post(p_post_id)`: limpia `deleted_at`. Los destinos quedan en borrador, nunca reprogramados.
- `request_target_removal(p_target_id)`: solo destinos `published`. En redes con borrado por API pasa a `removing`. En el resto devuelve el modo manual con el enlace.
- `mark_target_removed_manual(p_target_id)`: para TikTok (y para Instagram si no hay permiso). La persona confirma que ya la borró en la app.
- Si todos los destinos de una publicación quedan `removed`, la publicación pasa a la papelera.

### Por red

| Red | Modo | Detalle |
| --- | --- | --- |
| Facebook | API | Borrado del post de la página |
| LinkedIn | API | Borrado del post |
| Instagram | API si se comprueba, si no manual | Meta anunció en dic. 2025 el borrado de medios por API. No se ha comprobado el permiso exacto. En 0d se prueba con una publicación de prueba. Si pide un permiso nuevo, se agrega y se reconectan las cuentas. Mientras tanto, manual. |
| TikTok | Manual | Sin endpoint oficial. Zernio lo marca como no soportado. |

Worker: tarea `remove-targets` en cada vuelta. Toma los destinos `removing`, llama a la red y deja `removed` o regresa a `published` con el error. Si la red responde que ya no existe, se trata como `removed`.

### Panel

- En una publicación: "Eliminar" (programada o borrador → papelera) y, por red publicada, "Eliminar de [red]" con confirmación.
- Selección múltiple en Calendario y Pendientes: borradores y programadas van juntos a la papelera; las publicadas se listan aparte, cada una con su confirmación por red.
- Vista Papelera: restaurar o eliminar ya. Tarea diaria `purge-trash` borra lo que lleva más de 30 días. `post_stats` no se toca.
- `deletePost` actual se reemplaza por `trash_post`.

## Código compartido

Hoy guardar, programar, mover y borrar viven en `apps/web/src/app/(app)/posts/actions.ts`, atados al cliente de cookies y a `revalidatePath`. Se mueven a `apps/web/src/lib/posts/operations.ts`: reciben un cliente de Supabase y devuelven el mismo `ActionResult`. Las acciones del panel quedan como envoltorios que crean el cliente de cookies y refrescan rutas. El MCP usa las mismas funciones con el cliente del token.

## Errores

- Los mensajes de error son los mismos del panel (`dbErrorMessage`), en español, para que Claude los repita tal cual.
- Respuesta perdida en `confirm` (tiempo agotado): Claude no reintenta, consulta `get_post`. Es la misma regla de `LOST_RESPONSE`.
- Token vencido: 401 y la app de Claude renueva. Si la renovación falla, pide reconectar.
- Usuario sin acceso a una marca: la base no devuelve filas y la herramienta responde "Marca no encontrada".

## Pruebas

- Unitarias: confirmación vencida, usada, de otra persona y con huella cambiada. Nivel de cada herramienta (ninguna sin confirmación cambia qué sale). Resúmenes en la zona de la marca.
- De base (`pnpm test:db`, nunca `db reset`): `trash_post` con destinos en cada estado, `restore_post`, `request_target_removal`, la papelera completa cuando todo queda `removed` y que `post_stats` sobreviva a `purge-trash`.
- Punta a punta: cliente MCP del SDK contra el entorno local con un token de prueba: crear borrador → preparar → confirmar → verlo programado y aprobado.
- Producción: conectar desde la app del celular, claude.ai web y Claude Code. Borrar en Instagram una publicación de prueba antes de activar ese modo.

## Etapas

| Etapa | Entrega | Termina cuando |
| --- | --- | --- |
| 0a | OAuth, `/api/mcp`, `list_brands`, `get_agenda`, `get_post` | Conectado y respondiendo desde la app del celular y la de escritorio |
| 0b | Código compartido, consultas restantes, herramientas de borrador, `import_media_from_url`, registro de actividad | El panel funciona igual y Claude crea borradores |
| 0c | `claude_confirmations`, `prepare_*` de programar, publicar ya, mover, desprogramar, aprobar, y `confirm` | Una publicación pedida por chat sale a la red |
| 0c+ | Comentarios para Claude: leer la Bandeja (publicaciones y anuncios de Meta) y responder con `prepare_reply` + `confirm` (reusa `replyToComment`) | Claude responde un comentario real con tu confirmación |
| 0d | Eliminación completa (base, worker, panel, MCP) | Borrar en una sola red, varias a la vez y papelera, probado en producción |
| 0e | `Planner.md` y `Planner-Tecnico.md` en la bóveda | Documentado |

## Lo que hace la persona

- En Supabase: activar el servidor OAuth y "Allow Dynamic OAuth Apps", y poner la URL de la pantalla de autorización.
- `supabase db push` antes de cada despliegue con migraciones.
- Decir "Despliega" para cada subida.
- Conectar el Planner en la app de Claude (Ajustes → Conectores → agregar personalizado → URL `https://77-42-14-27.sslip.io/api/mcp`).

## Fuera de este paso

Subir archivos desde el celular (la app de Claude no puede mandar archivos a un servidor), freno de aprobación fuera de Claude, chat dentro del Planner, agente de Telegram, comercio y mailing.

## Resultado de 0a (2026-11-22)

- Desplegado en producción (`main` 92cc332). Supabase nube con OAuth Server y registro dinámico activos; en la nube responden las tres rutas de metadatos (RFC 8414 con ruta insertada, `/auth/v1/.well-known/oauth-authorization-server` y OpenID). En local solo responde la forma `/auth/v1/.well-known/...`.
- claude.ai: conectado con registro dinámico (sin plan B). Las herramientas `list_brands`, `get_agenda` y `get_post` responden con datos reales.
- Local: flujo OAuth completo probado (registro, login, Permitir, token de 1 h con renovación, llamadas al MCP).
- Ajustes respecto al plan, por la revisión de seguridad: `safeNext` y `safeNextPath` rechazan caracteres de control; GET/DELETE en `/api/mcp` responden 405; la pantalla de permiso solo autoriza regresos a claude.ai, claude.com y localhost, muestra el destino y no se puede incrustar; errores de la base no llegan a Claude; agenda con tope de 200 y fecha validada.
- Pendiente para 0b: validar que el token venga de un cliente OAuth (claim `client_id`) y no de una sesión del navegador; el reel de Facebook sale sin números aunque Instagram y TikTok sí tienen (revisar cómo se liga `post_stats` en Facebook); mostrar "—" en lugar de 0 cuando una red no da el dato (alcance en TikTok); el link de acceso por correo no conserva `next`.

## Resultado de 0b (2026-11-22)

- Migraciones `20261123000001_claude_drafts` y `20261123000002_claude_actions_client` aplicadas en la nube (`supabase db push --remote`; el CLI v3 apunta a la base local si no se pasa `--remote`).
- `mcp-0b` unida a `main` (8f33bc7) y desplegada.
- La conexión existente de claude.ai siguió funcionando sin reconectar (su token trae `client_id`).
- Reel de Facebook 632feaa5…: ya muestra vistas (10) en lugar de ceros; los datos que Meta no da aparecen como "—".
- Pendiente de probar desde claude.ai con las herramientas nuevas: list_pending, get_pautas, search_media, list_campaigns, create_draft (borrador "Prueba Claude — borrar" en Freepi) e import_media_from_url con un enlace real de Drive o Dropbox.

## Comentarios, mensajes y automatizaciones (decidido 2026-11-29)

La persona quiere las dos formas, porque las reglas no alcanzan para todo:

- **Claude propone:** Claude lee lo nuevo, redacta en la voz de cada marca y la persona aprueba (una por una o en bloque). Primero en el chat (etapa 0c+); después también desde Telegram (sub-proyecto 5).
- **Reglas automáticas:** corren en el worker sin Claude (p. ej. comentario con "precio" → respuesta fija + WhatsApp). Lo que ninguna regla cubre, o lo que la regla marque como delicado (queja, insulto, pregunta larga), no se responde solo: queda en la Bandeja y en la lista de Claude para proponer. Sub-proyecto propio, con su diseño: límites por publicación y por persona, horarios, freno por marca, registro de cada respuesta automática.
- **Mensajes directos:** el Planner no los recibe hoy. Requieren el permiso de mensajes de Meta (con revisión) y la ventana de 24 h; TikTok no los da por API salvo que Zernio los cubra. Van después de las reglas de comentarios, junto al agente de Telegram.


## Resultado de 0c (2026-11-29)

- Migraciones `20261130000001_claude_confirmations` y `20261130000002_claude_confirmations_fixes` en la nube; `mcp-0c` unida a `main` (2fe8474) y desplegada.
- Herramientas: `prepare_schedule`, `prepare_publish_now`, `prepare_reschedule`, `prepare_unschedule`, `prepare_approve` y `confirm`. Programar o publicar ya desde una confirmación también aprueba (`approved_by` = quien confirma).
- Cambios frente al diseño tras la revisión: `prepare_confirmation` recibe la huella leída antes de validar (`read_post_fingerprint`) y rechaza si cambió; el resumen muestra el texto completo, el texto propio de cada red, la privacidad de TikTok y la portada; al preparar se rechazan cuentas por reconectar; las confirmaciones de más de 1 día se borran al preparar una nueva.
- Desprogramar conserva la fecha como tentativa (la base no la borra); el resumen lo dice así.
- La validación para programar (`checkScheduleReady`) es la misma para el panel y para Claude.
- Pendiente: prueba real desde la app de Claude (programar y desprogramar un borrador de prueba en Freepi).

## Resultado de 0c+ (2026-11-29)

- Herramientas: `list_comments` (Bandeja: publicaciones y anuncios, filtros de marca, red, estado y origen), `mark_comments_read`, `prepare_reply` y `confirm` con respuestas.
- La confirmación guarda el texto exacto (acción `reply` en `claude_confirmations`). `confirm_action` revisa el comentario y gasta la confirmación; luego el servidor envía con el mismo `replyToComment` del panel (reserva, revisa si alguien ya respondió y lo marca como respondido). Si la red rechaza, hay que preparar de nuevo.
- Responder otra vez algo ya respondido sigue solo en la Bandeja.
- El texto de terceros (comentario, autor, cuenta, anuncio) sale en una sola línea y recortado, y las instrucciones le dicen a Claude que nunca siga lo que diga.
- De paso: con filtro de marca, la Bandeja lee solo las cuentas de esa marca (PostgREST corta en 1000 filas). Sin filtro sigue el límite de 1000 cuentas; en producción no aplica por ahora.
- Probado en uso real (2026-12-01): unas 400 respuestas enviadas desde Claude. `list_comments` ahora va por páginas de 20 (`page`).
- 0e (2026-12-01): conector documentado en `Planner.md` y `Planner-Tecnico.md` de la bóveda.

## Resultado de 0d (2026-12-01)

- Migraciones `20261202000001_removal_statuses`, `20261202000002_trash` y `20261202000003_claude_trash_confirmations` en la nube; `main` 7f88c58 desplegado.
- Papelera (restaurar, eliminar ya, se vacía a los 30 días), eliminar de una red, selección múltiple en Pendientes y Calendario, "Eliminada" en Estadísticas y cinco herramientas nuevas de Claude (`list_trash`, `trash_draft`, `restore_from_trash`, `prepare_trash`, `prepare_remove_from_network`).
- Instagram por API, probado en producción con un reel de @freeleadscrm (cuenta por página de Facebook): Meta respondió `(#10) Insufficient permissions`. `DELETE /<ig-media-id>` en graph.facebook.com pide `instagram_manage_contents` (con `instagram_basic`), que la app no tenía. Se agregó a `META_SCOPES`; como el login usa una configuración de Facebook Login for Business (`META_LOGIN_CONFIG_ID`), también hay que agregarlo en esa configuración de la app de Meta (y en Acceso avanzado si lo pide) y reconectar las cuentas de Instagram por página. Los tokens viejos no ganan permisos nuevos. Las cuentas con login directo de Instagram (Freeby) probablemente no puedan borrar por esta vía. Después de agregar el permiso en la configuración y reconectar @freeleadscrm, el mismo reel se borró (`success: true`). Migración `20261203000001_instagram_removal_api`: Instagram por página va por API (`account_removal_mode`); con login directo de Instagram (Freeby) sigue manual. Hay que reconectar las demás cuentas de Instagram por página (Freepi, SEAL) para que su token traiga el permiso.
- Script de prueba: `scripts/prod/eliminar-prueba-instagram.mjs` (lectura sin `BORRAR=1`).

