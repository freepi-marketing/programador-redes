import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Db } from '@programador/db'
import { TEAM_TZ, dayKeyInTz } from '@/lib/time'
import { brandWith } from '@/lib/posts/data'
import { agendaRange, formatAgenda, formatBrands, formatCampaigns, formatMedia, formatPautas, formatPending, formatPost } from './format'
import { AGENDA_LIMIT, readAgenda, readBrands, readBrandTimezone, readCampaigns, readMedia, readPautas, readPending, readPost } from './read'

const INSTRUCTIONS = [
  'Planner del equipo de Freepi: marcas, cuentas de redes, calendario y publicaciones.',
  'Las fechas y horas están en la zona de cada marca; sin marca, en America/Mexico_City.',
  'Usa list_brands para conocer los ids de marca y get_agenda para ver qué sale. Los ids de publicación aparecen en la agenda.',
].join(' ')

function text(value: string) {
  return { content: [{ type: 'text' as const, text: value }] }
}

/** Un error de lectura se le devuelve a Claude como texto, sin tirar la petición ni filtrar el mensaje de la base. */
async function safe(run: () => Promise<string>) {
  try {
    return text(await run())
  } catch (err) {
    console.error('[mcp]', err)
    return { ...text('No se pudo leer del Planner. Intenta de nuevo en un momento.'), isError: true }
  }
}

/** "YYYY-MM-DD" que además sea un día que existe (no 2030-02-31). */
function isCalendarDate(value: string): boolean {
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

export function buildServer(db: Db): McpServer {
  const server = new McpServer({ name: 'planner', version: '0.1.0' }, { instructions: INSTRUCTIONS })

  server.registerTool(
    'list_brands',
    {
      title: 'Marcas y cuentas',
      description: 'Lista las marcas del Planner con su id, zona horaria y cuentas de redes conectadas (y si alguna está por reconectar).',
      annotations: { readOnlyHint: true },
    },
    () => safe(async () => formatBrands(await readBrands(db))),
  )

  server.registerTool(
    'get_agenda',
    {
      title: 'Agenda',
      description: 'Publicaciones con fecha en un día o rango, con hora local, marca y estado por red (programada, publicada, falló…). Úsala para "¿qué sale hoy?" u "organiza mi día".',
      inputSchema: {
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida, usa YYYY-MM-DD.')
          .refine(isCalendarDate, 'Fecha inválida, usa YYYY-MM-DD.')
          .optional().describe('Día inicial YYYY-MM-DD en la zona de la marca. Por defecto, hoy.'),
        days: z.number().int().min(1).max(31).optional().describe('Cuántos días incluir. Por defecto 1.'),
        brand_id: z.uuid().optional().describe('Solo esta marca (id de list_brands). Sin él, todas.'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ from, days, brand_id }) =>
      safe(async () => {
        const tz = brand_id ? await readBrandTimezone(db, brand_id) : TEAM_TZ
        if (!tz) return 'Marca no encontrada.'
        const range = agendaRange(from ?? dayKeyInTz(new Date().toISOString(), tz), days ?? 1, tz)
        const posts = await readAgenda(db, { ...range, brandId: brand_id })
        const out = formatAgenda(posts, range.label)
        return posts.length >= AGENDA_LIMIT
          ? `${out}\n\n(Se muestran las primeras ${AGENDA_LIMIT}; pide un rango más corto para ver el resto.)`
          : out
      }),
  )

  server.registerTool(
    'get_post',
    {
      title: 'Detalle de publicación',
      description: 'Texto completo, fecha, estado por red, enlace y números (vistas, alcance, me gusta, comentarios, compartidos, guardados) de una publicación. Úsala para "¿cómo va tal publicación?".',
      inputSchema: { post_id: z.uuid().describe('Id de la publicación (aparece en get_agenda).') },
      annotations: { readOnlyHint: true },
    },
    ({ post_id }) =>
      safe(async () => {
        const post = await readPost(db, post_id)
        return post ? formatPost(post) : 'La publicación no existe o no es visible para tu cuenta.'
      }),
  )

  server.registerTool(
    'list_pending',
    {
      title: 'Pendientes',
      description: 'Lo que necesita atención: publicaciones por aprobar, fallidas, por revisar, vencidas o pausadas, y cuentas por reconectar.',
      annotations: { readOnlyHint: true },
    },
    () => safe(async () => formatPending(await readPending(db))),
  )

  server.registerTool(
    'get_pautas',
    {
      title: 'Pautas y anuncios',
      description: 'Pautas con fechas, gasto y si sus campañas de Meta están activas o pausadas. Con "search" busca por nombre de pauta o de campaña (también campañas de Meta sin pauta). Úsala para "¿ya está activa tal campaña?".',
      inputSchema: {
        brand_id: z.uuid().optional().describe('Solo esta marca.'),
        search: z.string().max(80).optional().describe('Texto del nombre de la pauta o de la campaña.'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ brand_id, search }) => safe(async () => {
      const { pautas, loose } = await readPautas(db, { brandId: brand_id, search })
      return formatPautas(pautas, loose)
    }),
  )

  server.registerTool(
    'search_media',
    {
      title: 'Biblioteca de archivos',
      description: 'Archivos de la biblioteca de una marca (lo más reciente primero), con id para usarlos en un borrador, tipo, medidas y si ya están listos.',
      inputSchema: {
        brand_id: z.uuid().describe('Marca (id de list_brands).'),
        search: z.string().max(80).optional().describe('Parte del nombre del archivo.'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ brand_id, search }) => safe(async () => {
      const brand = await brandWith(db, brand_id)
      if (!brand) return 'Marca no encontrada.'
      return formatMedia(brand.name, await readMedia(db, { brandId: brand_id, search }))
    }),
  )

  server.registerTool(
    'list_campaigns',
    {
      title: 'Campañas de contenido',
      description: 'Campañas de contenido del Planner (no son anuncios) con fechas, estado y objetivo; su id sirve para ligar un borrador.',
      inputSchema: { brand_id: z.uuid().optional().describe('Solo esta marca.') },
      annotations: { readOnlyHint: true },
    },
    ({ brand_id }) => safe(async () => formatCampaigns(await readCampaigns(db, brand_id))),
  )

  return server
}
