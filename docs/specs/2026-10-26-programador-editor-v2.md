# Editor de publicaciones v2

Fecha: 2026-10-26 · Estado: aprobado por el usuario

## Objetivo

Hacer que publicar sea intuitivo:
- El editor se abre como ventana sobre el calendario y muestra una vista previa en vivo.
- Los archivos se suben ahí mismo.
- Las cuentas se eligen con su icono de red.
- Los avisos salen agrupados.

El funcionamiento de fondo no cambia: siguen igual `savePost`, `schedule_post`, las reglas por red, la biblioteca en R2 y el worker.

## Hallazgo: Instagram acepta 3:4

El 2026-10-26 creamos un contenedor real (sin publicar) en @freeleadscrm con una imagen de 2160×2880. La API respondió `FINISHED`.

La regla de feed de Instagram pasa de 4:5–1.91:1 a **3:4–1.91:1**. Mensaje nuevo: "En el feed, Instagram acepta imágenes entre 3:4 (vertical) y 1.91:1 (horizontal)."

Pendiente: confirmar lo mismo para elementos de carrusel en la primera publicación real de carrusel.

## Decisiones

| Tema | Decisión |
|---|---|
| Dónde se abre | Ventana (modal) sobre el calendario. Las páginas `/brands/[id]/posts/new` y `/posts/[id]/edit` siguen existiendo con el mismo editor |
| Subida | Directa en el editor (arrastrar o elegir). Usa las mismas acciones `startMediaUpload` / `completeMediaUpload`, así que el archivo queda en la biblioteca de la marca. "Elegir de la biblioteca" se conserva |
| Procesado | El worker sigue procesando (medidas, JPG, miniatura). El editor muestra la imagen local al instante y consulta el estado cada 3 s hasta que esté lista |
| Formato | Un solo selector de tipo: Imagen, Carrusel, Story, Reel y Video (Video solo si hay Facebook). Se traduce al formato de cada red |
| Texto | Pestañas "General" + una por cuenta elegida (en lugar del botón "Texto propio"). Una pestaña vacía usa el texto general |
| Iconos | `@tabler/icons-react` (marcas de Instagram, Facebook, TikTok y YouTube), con el color de cada red |
| Avisos | Agrupados por código y mensaje, con conteo ("…(7 archivos)"). Primero los errores |

## Tipo de contenido → formato por red

| Tipo | Instagram | Facebook |
|---|---|---|
| Imagen | post | post |
| Carrusel | carousel | post (varias fotos) |
| Story | story | story |
| Reel | reel | reel |
| Video | — (no aplica; aviso) | video |

- **Sugerencia automática** mientras no lo cambies a mano: un video → Reel; más de un archivo → Carrusel; si no, Imagen.
- **Al editar:** el tipo sale del formato del primer destino (`post` con más de un archivo cuenta como Carrusel).
- **TikTok y YouTube:** aparecen apagados ("Pronto") hasta sus planes.

## Estructura del editor (ventana)

- **Encabezado.**
  - Punto de la marca, "Nueva publicación" o "Editar publicación", y el nombre de la marca.
  - Al editar, los estados de cada destino.
  - Al editar, el enlace "Ver detalle" a `/posts/[id]` (ahí siguen Aprobar, Reintentar y "¿Salió?").
  - Botón de cerrar (también con Esc).
- **Columna izquierda.**
  1. Cuentas: círculos con avatar o inicial e insignia de la red. Activa = anillo rosa. Una cuenta que hay que reconectar no se puede activar (sí desactivar) y muestra un punto rojo.
  2. Zona para soltar archivos y botón "Elegir de la biblioteca" (abre la cuadrícula de la biblioteca dentro del editor).
  3. Archivos elegidos como miniaturas, ordenables arrastrando o con flechas, con una X para quitar. Los que se están subiendo muestran su barra de progreso; los que se están procesando, "Procesando…"; los fallidos, "No se pudo procesar; quítalo".
  4. Tipo de contenido (botones segmentados).
  5. Pestañas de texto con contador según el límite de la red (Instagram 2,200; Facebook 63,206).
  6. Avisos agrupados de las cuentas activas.
- **Columna derecha: vista previa** con pestañas por cuenta activa.
  - Instagram feed: teléfono con encabezado (avatar y nombre), imagen en su proporción real (3:4 a 1.91:1), carrusel con flechas, "1/N" y puntos, iconos de acciones, y texto cortado a 2 líneas / 125 caracteres con "… más".
  - Instagram Story/Reel: 9:16 a pantalla completa con el nombre encima.
  - Facebook: tarjeta del feed con nombre, "Ahora · 🌐", texto cortado a 4 líneas / 240 caracteres con "… Ver más", y medios (1 = completa; 2 o más = cuadrícula con "+N").
  - Sin cuentas o sin archivos: estado vacío con una indicación.
- **Pie.**
  - Fecha y hora (hora de la marca).
  - Cancelar, Guardar borrador y "Programar dd/mm hh:mm", que queda deshabilitado con errores, sin cuentas o sin fecha.
  - Mensaje de error del servidor.
- **En celular:** una sola columna, con la vista previa debajo del formulario.

## Calendario

Parámetros nuevos de `/calendar` (los actuales `vista`, `dia` y `marca` no cambian):

| Parámetro | Abre |
|---|---|
| `nueva=<brandId>` (+ `fecha=YYYY-MM-DD` opcional, hora 10:00) | Editor vacío de esa marca |
| `nueva=elegir` (+ `fecha`) | Selector de marca; al elegir pasa a `nueva=<brandId>` |
| `editar=<postId>` | Editor de esa publicación. Si ya no es editable, redirige a `/posts/[id]` |

- **"+ Post":** botón primario en la cabecera, siempre visible. Con marca filtrada abre `nueva=<marca>`; sin marca, `nueva=elegir`.
- **"+" de cada día futuro:** lo mismo con `fecha`.
- **Clic en una publicación:** si todos sus destinos son movibles abre `editar=<id>`; si no, `/posts/[id]`.
- **Al guardar o cerrar:** se quita el parámetro y se refresca el calendario.

## Datos

- **`AccountLite`** gana `avatar_url`.
- **`loadMediaByIds(brandId, ids)`** devuelve `LibraryItem[]` solo de esos ids. `loadLibrary` comparte con ella el mapeo de filas.
- **Server action `refreshMedia(brandId, ids)`** para la consulta de estado.

## Fuera de alcance

- Edición o recorte de imágenes.
- Música.
- Colaboradores.
- Generar caption con IA.
- Vista previa exacta píxel a píxel.
- La planeación (juntas, grabaciones, campañas): tendrá su propio spec.

## Pruebas

- **Unitarias:**
  - Regla 3:4 de Instagram.
  - Tipo → formato por red, sugerencia y tipo desde formatos.
  - Agrupación de avisos.
  - Corte de texto de la vista previa.
- **Se mantienen:** web, publishers, worker y typecheck.
- **En el navegador, en oscuro y en claro:**
  1. Crear desde "+ Post" sin marca.
  2. Subir 2 imágenes 3:4 directo y ver la vista previa local y luego "lista".
  3. Cambiar tipo y pestañas de texto.
  4. Ver los avisos agrupados.
  5. Guardar borrador, reabrir desde el calendario, programar y desprogramar.
  6. Probar en celular.
