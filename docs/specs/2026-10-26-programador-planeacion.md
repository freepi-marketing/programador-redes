# Planeación: actividades, campañas y anuncios (Plan A)

Fecha: 2026-10-26 · Estado: aprobado por el usuario

## Objetivo

Llevar en el mismo calendario de publicaciones lo que el equipo planea, a la manera de Henry:

- **Actividades:** juntas, grabaciones y tareas.
- **Campañas:** periodos con objetivo y presupuesto que agrupan contenido.
- **Anuncios planeados de Meta.**
- **Notas y pendientes** dentro de cada uno.

El **Plan B** (después) conecta la cuenta publicitaria de cada marca y trae los resultados reales a los anuncios.

## Decisiones

| Tema | Decisión |
|---|---|
| Calendario | Uno solo, con capas que se prenden y apagan: Publicaciones, Actividades, Campañas y Anuncios (`?capas=pub,act,camp,ads`; sin parámetro = todas). El filtro de marca aplica a todo; las actividades sin marca se ven siempre |
| Crear | El botón "Nuevo" y el "+" de cada día abren un selector: Publicación, Actividad, Campaña o Anuncio |
| Ventanas | Cada elemento se abre en una ventana sobre el calendario (`?actividad=`, `?campana=`, `?anuncio=` con un id o `nueva`; `fecha` opcional), con las pestañas Detalles, Notas y Pendientes. La campaña agrega "Contenido" (lo que agrupa) |
| Repetición | Ninguna, diaria, semanal, quincenal o mensual, con fecha "hasta" opcional. Se expande al leer el rango del calendario. Editar o borrar afecta toda la serie (sin excepciones por día) |
| Zona horaria | La de la marca. Una actividad sin marca usa la del equipo (`America/Mexico_City`) |
| Equipo | Los responsables son correos de `allowed_emails`. Nueva tabla `team_profiles` con el nombre. Página "Equipo" para dar o quitar acceso y poner nombres (nadie se puede quitar a sí mismo) |
| Pendientes | Tabla `checklist_items` con exactamente un padre (actividad, campaña o anuncio), texto, hecho, responsable y orden. Se guardan junto con su elemento (reemplazo completo) |
| Publicación ↔ campaña | `posts.campaign_id`. Se asigna con la RPC `set_post_campaign`, que funciona aunque la publicación ya haya salido. El editor gana el campo "Campaña (opcional)" |
| Consistencia | Llaves foráneas compuestas `(campaign_id, brand_id)`: un elemento solo puede pertenecer a una campaña de su misma marca. Si se borra la campaña, el elemento se queda sin campaña |
| Montos | En MXN, con dos decimales |

## Modelo

### `campaigns`

- `brand_id` (obligatoria), `name` (1–80 caracteres), `objective` (≤500).
- `starts_on` y `ends_on` (fin ≥ inicio).
- `budget_mxn` (opcional, ≥0).
- `status`: planned, active o finished.
- `color` (opcional; si no, el de la marca) y `notes`.
- `unique (id, brand_id)`.

### `activities`

- `brand_id` (opcional), `campaign_id` (solo si hay marca).
- `kind`: junta, grabacion o tarea. `title` (1–120 caracteres).
- `starts_at` y `ends_at` (opcional, ≥ inicio), `all_day`.
- `recurrence` y `recurrence_until`.
- `location`, `color`, `assignees` (hasta 20 correos) y `notes`.

### `ad_plans`

- `brand_id` y `campaign_id` (opcional), `name`.
- `objective`: awareness, traffic, engagement, leads o sales.
- `budget_type` (daily o total) y `budget_mxn`.
- `starts_on` y `ends_on` (opcional).
- `status`: planned, in_review, active, paused o finished.
- `ads_manager_url` (vacío o `https://…`), `notes`.
- `meta_campaign_id` (lo usa el Plan B).

### Seguridad

- **RLS** de equipo (`is_team_member()`) en las cuatro tablas y en `team_profiles` (esta, solo lectura).
- **Escritura de `allowed_emails` y `team_profiles`** solo mediante las RPC `add_team_member`, `remove_team_member` y `list_team`, todas security definer con `require_team_member`.

## Calendario

- **Barra de campaña** en cada día que dura: fondo con el color al 18% y nombre al inicio de la campaña o de cada semana.
- **Actividad:** icono del tipo (personas, cámara o casilla) en su color, hora (o nada si es de todo el día) y título.
- **Anuncio:** icono de megáfono, nombre y presupuesto ("$3,000" o "$500/día") el día que empieza.
- **Clic** en cualquiera abre su ventana.

## Ventanas

- **Actividad.**
  - Título y tipo.
  - Fecha, inicio y fin, con atajos de 30 min / 1 h / 2 h, o todo el día.
  - Repetir, con "hasta".
  - Marca (opcional, "Ninguna — actividad general") y campaña de esa marca.
  - Lugar o link, color ("Auto" y 6 colores) y responsables (chips del equipo).
- **Campaña.**
  - Nombre, marca, fechas, objetivo, presupuesto, estado y color.
  - Pestaña "Contenido" con sus publicaciones, actividades y anuncios (enlaces a cada uno).
- **Anuncio.**
  - Nombre, marca y campaña.
  - Objetivo de Meta y presupuesto diario o total.
  - Fechas, estado y enlace al Administrador de anuncios.
- **Todas.**
  - Notas: texto libre.
  - Pendientes: casillas con responsable y conteo "1 de 3".
  - Pie con Borrar (al editar, con confirmación), Cancelar y Guardar.
  - Esc o la X para cerrar.

## Fuera de alcance (Plan A)

- Resultados de Meta (Plan B).
- Google Calendar.
- Clientes con acceso.
- Excepciones de un día dentro de una serie.
- Notificaciones (Telegram, en su propio plan).

## Pruebas

- **Base de datos.**
  - Un miembro crea, edita y borra en las cuatro tablas; alguien que no es del equipo no ve nada.
  - El pendiente tiene exactamente un padre.
  - Una campaña de otra marca se rechaza.
  - `set_post_campaign` funciona sobre una publicación ya publicada y rechaza una campaña de otra marca.
  - Las RPC del equipo: agregar, renombrar, quitar, no quitarse a sí mismo, y una persona fuera del equipo es rechazada.
- **Unitarias.**
  - Capas.
  - Formato de moneda.
  - Validaciones.
  - Conversión de fecha y hora local a UTC.
  - Atajos de duración.
  - Expansión de repeticiones, incluido el cambio de horario en Nueva York.
  - Valores iniciales de las ventanas.
- **Navegador.**
  1. Crear una campaña, una actividad semanal con pendientes y un anuncio.
  2. Ver las capas y apagarlas.
  3. Ligar una publicación a la campaña.
  4. Ver la pestaña Contenido.
  5. Dar acceso a un correo en Equipo y quitarlo.
  6. Revisar en celular, en oscuro y en claro.
