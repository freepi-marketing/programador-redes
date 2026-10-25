# Diseño visual del programador (identidad Freeleads)

Fecha: 2026-10-25 · Estado: aprobado por el usuario

## Objetivo

Darle al panel (`apps/web`) un diseño propio basado en el DESIGN.md de Freeleads (estructura tipo Henry + identidad rosa/amarillo/azul/navy), sin cambiar su funcionamiento. Hoy el panel usa clases sueltas de Tailwind, sin tokens ni componentes compartidos, y un `globals.css` forzado a claro.

## Decisiones

| Tema | Decisión |
|---|---|
| Alcance | Rediseño completo: tokens + componentes propios + sidebar flotante + las 21 pantallas |
| Tema | Oscuro por defecto y claro como par; botón en el sidebar; se guarda en cookie `theme` y se aplica en el servidor (sin parpadeo) |
| Librería | Componentes propios con Tailwind 4 (sin shadcn/ui). Iconos con `lucide-react` |
| Tipografía | Bricolage Grotesque (UI) y JetBrains Mono (horas, IDs) vía `next/font/google`. Sin serif |
| Navy | `#0B1F4B` provisional (marcado ⚠️ en el DESIGN.md); se cambia en un solo token |
| Funcionamiento | Sin cambios: acciones, validaciones, drag and drop, permisos y consultas quedan igual |

## Tokens

Fuente única en `apps/web/src/app/globals.css`, valores exactos del DESIGN.md §2, §4 y §9:

- Marca: `--fl-pink #F04DA1`, `--fl-yellow #FFCA3D`, `--fl-blue #0057AD`, `--fl-navy #0B1F4B`.
- Superficies y texto por tema: `--bg`, `--surface`, `--border`, `--border-strong`, `--text`, `--text-2`, `--text-muted`, `--glass`, `--glass-dense`, `--scrim`. Claro en `:root`, oscuro en `:root[data-theme="dark"]`.
- Acentos "suave + texto" por tema: `--primary-soft/--primary-text` (rosa), `--active-soft/--active-text` (amarillo), `--info-soft/--info-text` (azul), `--success-soft/--success-text`, `--danger-soft/--danger-text`, más sólidos `--success #5FAE4F` y `--danger #CF9898`.
- Radios `--r-badge 6`, `--r-ctrl 8`, `--r-chip 12`, `--r-row 14`, `--r-float 16`, `--r-side 18` y sombras `--shadow-1/2/3`.
- Todo se expone a Tailwind con `@theme inline` (p. ej. `bg-surface`, `text-muted`, `border-border`, `rounded-row`, `bg-pink`), para que las pantallas no usen hex.
- Foco global: anillo 2px `--fl-pink` con offset 2px (`:focus-visible`).

## Componentes (`apps/web/src/components/ui/`)

Cada uno en su archivo, sin estado propio salvo donde se indica:

- `Button` — variantes `primary` (rosa, blanco), `secondary` (borde `--border-strong`), `ghost`, `danger`; tamaños `md` (32px) y `sm` (28px); acepta `href` para renderizar `Link`.
- `Badge` — tonos `primary | active | info | success | danger | neutral`, siempre fondo suave + texto.
- `StatusBadge` — mapea el estado de destino/publicación a etiqueta y tono: programada→info, por aprobar→primary, publicando→active, publicada→success, fallida/en revisión/vencida→danger, borrador/pausada→neutral.
- `Tag` — neutro (`--border` + `--text-2`), para formato (Post, Reel, Historia, Carrusel).
- `Input`, `Textarea`, `Select`, `Field` (etiqueta `eyebrow` + control + ayuda/error) — alto 36px, fondo `--bg`, foco con anillo rosa.
- `Card` (nivel 0, radio 14) y `ListRow` (miniatura 40px, texto, metadatos, lado derecho).
- `DateChip` — 58px, día `eyebrow` + número `stat`; `today` en rosa.
- `Segmented` — grupo de enlaces/botones con opción activa en `--border`.
- `PageHeader` — título 22/700, subtítulo, acciones a la derecha, línea inferior.
- `EmptyState` — título, una línea, CTA.
- `BrandDot` — punto con el color de la marca.

Escala tipográfica del DESIGN.md §3 como utilidades (`text-title`, `text-section`, `text-body`, `text-control`, `text-meta`, `text-badge`, `eyebrow`).

## Estructura de la app

- `app/layout.tsx`: fuentes, `lang="es"`, título "Programador", lee la cookie `theme` y pone `data-theme` en `<html>` (por defecto `dark`).
- `(app)/layout.tsx`: sidebar flotante de 256px (12px de margen, radio 18, sombra 1) + contenido sobre `--bg` sin contenedor.
- Sidebar: wordmark → eyebrow "PUBLICAR" → Calendario, Pendientes (badge rosa con conteo), Marcas → eyebrow "MARCA" → selector de marca (enlaces a `/calendar?marca=<id>`, "Todas" incluida) → pie con cambio de tema, correo y Salir. Item activo con el estilo amarillo del DESIGN.md §2.4. Colapsable a iconos (estado en cookie `sidebar`).
- El selector de marca reemplaza los botones de filtro que hoy están arriba del calendario; el parámetro `?marca=` no cambia.
- Móvil (<768px): sidebar oculto y tab bar inferior de 60px con glass.
- Cambiar tema: server action que escribe la cookie y revalida; el botón también cambia `data-theme` al instante en el cliente.

## Pantallas

| Pantalla | Cambio |
|---|---|
| Login | Tarjeta centrada sobre `--bg`, wordmark, campo y botón primario |
| Calendario mes | `PageHeader` con mes, flechas, "Hoy", `Segmented` Mes/Semana y "Nueva"; cuadrícula con celdas `--surface`, borde, hoy en rosa; publicaciones como mini filas con punto de marca, hora mono y color de estado |
| Calendario semana | Fila de `DateChip` + lista de `ListRow` por día; drag and drop igual que hoy |
| Pendientes | Grupos con `group` + filas `ListRow` con `StatusBadge` y acciones |
| Marcas / nueva / detalle | Tarjetas de marca con logo, cuentas conectadas como filas, botones del sistema |
| Biblioteca de medios | Cuadrícula de miniaturas radio 12, estado de procesado con `Badge` |
| Conectar Meta | Tarjeta con pasos y botón primario |
| Editor / editar | Formulario con `Field`, tarjetas por cuenta destino, avisos con tonos `danger`/`active` |
| Detalle de publicación | Cabecera con `StatusBadge`, filas por destino, acciones con `Button` |

## Fuera de alcance

Cambios de funcionamiento, nuevas pantallas (dashboard, checklist de onboarding), logo de Freeleads real, animaciones.

## Pruebas y verificación

- Las 41 pruebas web y `pnpm typecheck` siguen pasando; `pnpm lint` sin errores.
- Prueba unitaria para `StatusBadge` (mapa estado → etiqueta y tono) y para la lectura de la cookie de tema.
- Revisión en el navegador de cada pantalla en oscuro y en claro, escritorio y móvil, con contraste legible (texto ≥ 4.5:1 en `--text`/`--text-2`).
