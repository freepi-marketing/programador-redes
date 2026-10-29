# Planner: rediseño oscuro, menú con calendario, Hoy y tablero

El programador pasa a llamarse **Planner**. Cambia el tema oscuro (inspirado en paneles negros con acentos fuertes, usando el rosa y el amarillo de Freeleads), el menú gana fecha del día y calendario chico, hay una página de inicio "Hoy", Pendientes se ve como tablero y las tarjetas del calendario se renuevan. El modo claro se queda y comparte componentes y acentos.

## Nombre

- "planner" **en minúsculas**, trazado como con pluma (como el "air" de iPad Air): letra **Sacramento** con relleno y contorno del mismo degradado, grosor parejo y puntas redondeadas, sin sombra. Oscuro: rosa con brillos blancos (`#FFD6EA → #FFFFFF → #F773B6 → #FFE3F1 → #F04DA1`). Claro: rosa con brillos rosa pálido (`#FF9ACB → #FFD6EA → #F04DA1 → #FFC2E0 → #D23A8B`). Al abrir el panel se dibuja una vez; sin animación con "reducir movimiento".
- El cuadrito del logo pasa a rosa (`#FFD6EA → #F04DA1 → #C2287A`) con un brillo suave.
- Menú contraído: solo el cuadrito. `<title>` y textos: "Planner" (el logo siempre en minúsculas).

## Tema oscuro

- Fondo `#0D0D10`, superficie `#141418`, superficie elevada `#1C1C22`, bordes `#24242B` / `#2E2E36`, texto `#F2F2F5`, texto 2 `#B4B4BE`, tenue `#8A8A96`.
- Acentos: rosa para lo principal (menú activo con fondo `#1C1C22` y rayita rosa de 2 px a la izquierda, botón primario, programado); amarillo para avisos y pendientes (por aprobar, contadores, aviso de espacio). Suaves: rosa `rgba(240,77,161,.14)` con texto `#FF8CC6`; amarillo `rgba(255,202,61,.14)` con texto `#FFCA3D`.
- Se queda la letra actual (Bricolage) para textos y números. Las etiquetas (`eyebrow`) pasan a JetBrains Mono en mayúsculas con más espacio entre letras, en ambos temas.
- Modo claro: mismos tokens actuales; cambia solo el menú activo (rayita rosa) y el `eyebrow` en mono.

## Menú lateral

- **Arriba:** ☀ (de 6:00 a 18:59, hora del navegador) o 🌙, con la fecha "Miércoles 29 de octubre". Abajo, calendario chico del mes con flechas de mes, hoy en rosa y un punto en los días con publicaciones (de todas las marcas, o de la marca filtrada si se está en el calendario). Al tocar un día abre `/calendar?vista=semana&fecha=<día>` (respetando la marca elegida).
- En medio, la navegación de siempre con "Hoy" como primer elemento, y luego las marcas.
- **Al fondo:** tarjeta "Espacio" con la barra de `media_storage_usage` (de 10 GB gratis; ámbar desde 8 GB, rojo arriba de 10), encima del tema y la cuenta.
- Contraído: sol o luna como ícono, sin calendario; la tarjeta de espacio pasa a un puntito de color con `title`.
- La barra de abajo del celular suma "Hoy" como primera pestaña.

## Página "Hoy" (`/hoy`)

- Es la primera página al entrar: `/` y el login redirigen a `/hoy`, y `safeNextPath` usa `/hoy` por defecto.
- Saludo con el nombre del perfil del equipo (o la parte antes de la @ del correo) y la fecha.
- Botones rápidos: Nueva publicación, Subir archivos y Nueva actividad. Con una sola marca van directo; con varias abren el selector de marca que ya existe en el calendario.
- Cuatro números: programadas en los próximos 7 días, por aprobar, con problemas (`failed`, `expired`, `paused`, `needs_review`) y publicadas en los últimos 7 días. Cada uno lleva a su lugar.
- Agenda del día en línea de tiempo vertical de 7:00 a 22:00, ampliada si hay algo fuera de ese rango. Aparecen las publicaciones (hora y zona de su marca, convertidas a la hora del navegador) y las actividades de planeación del día, con una línea rosa de "ahora" que se mueve cada minuto. Vacía: "Hoy no hay nada programado" y un botón para crear.

## Pendientes en tablero

- Columnas: **Borrador** (`draft`), **Por aprobar** (`pending_approval`), **Programada** (`scheduled`, `publishing`), **Con problemas** (`failed`, `expired`, `paused`, `needs_review`) y **Publicada** (`published` de los últimos 7 días). Cada una con su contador y un máximo de 50 tarjetas (con "y N más").
- Tarjeta: miniatura del primer archivo, marca (punto de color), red e ícono, cuenta, formato, hora local de la marca y, en "Con problemas", el error o la ayuda que ya existe. Al tocarla se abre la publicación como hoy.
- Sin arrastrar entre columnas. En celular las columnas se desplazan de lado.
- El contador del menú (`countPending`) no cambia: sigue contando lo que necesita a una persona.

## Tarjetas del calendario

- Rayita de 3 px arriba con el color de la marca, miniatura pequeña del primer archivo (si hay), hora, texto cortado e íconos de red (`NetworkIcon`) con el color suave de su estado. Se conservan el arrastre y los enlaces.

## Fuera de esta fase

Arrastrar en el tablero, notificaciones, cambios en el editor.
