import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { TEAM_TZ, brandLocalToUtc, dayKeyInTz, utcToBrandLocal } from '@/lib/time'
import { brandWith } from '@/lib/posts/data'
import { dbErrorMessage } from '@/lib/posts/errors'
import { checkDraft, saveClaudeDraft } from '@/lib/posts/operations'
import { logAction } from './audit'
import type { McpAuth } from './auth'
import { agendaRange, formatAgenda, formatBrands, formatCampaigns, formatIssues, formatMedia, formatPautas, formatPending, formatPost } from './format'
import type { McpDeps } from './handler'
import {
  AGENDA_LIMIT,
  readAgenda,
  readBrands,
  readBrandTimezone,
  readCampaigns,
  readDraftState,
  readMedia,
  readPautas,
  readPending,
  readPost,
} from './read'

const INSTRUCTIONS = [
  'Planner del equipo de Freepi: marcas, cuentas de redes, calendario y publicaciones.',
  'Las fechas y horas están en la zona de cada marca; sin marca, en America/Mexico_City.',
  'Usa list_brands para conocer los ids de marca y de cuenta (create_draft pide ids de cuenta) y get_agenda para ver qué sale. Los ids de publicación aparecen en la agenda.',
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

/** "YYYY-MM-DDTHH:mm" con un día y una hora que existen (no 2030-02-31 ni 24:00). */
function isLocalDateTime(value: string): boolean {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!match) return false
  return isCalendarDate(match[1]) && Number(match[2]) <= 23 && Number(match[3]) <= 59
}

/** "YYYY-MM-DD" que además sea un día que existe (no 2030-02-31). */
function isCalendarDate(value: string): boolean {
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

export function buildServer(auth: McpAuth, deps: McpDeps = {}): McpServer {
  const { db } = auth
  const server = new McpServer({ name: 'planner', version: '0.1.0' }, { instructions: INSTRUCTIONS })

  server.registerTool(
    'list_brands',
    {
      title: 'Marcas y cuentas',
      description: 'Lista las marcas del Planner con su id, zona horaria y cuentas de redes con su id de cuenta (el que pide create_draft) y si alguna está por reconectar.',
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

  const FORMAT = z.enum(['post', 'carousel', 'reel', 'story', 'video', 'short', 'photo_carousel'])
  const LOCAL_DATE_ERROR = 'Usa YYYY-MM-DDTHH:mm en la hora de la marca.'
  const LOCAL_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, LOCAL_DATE_ERROR).refine(isLocalDateTime, LOCAL_DATE_ERROR)
  const isPast = (iso: string | null) => iso !== null && Date.parse(iso) <= Date.now()
  const TARGETS = z.array(z.object({
    account_id: z.uuid().describe('Cuenta (de list_brands).'),
    format: FORMAT.optional().describe('Formato; si falta, se elige según los archivos.'),
    caption_override: z.string().max(5000).optional().describe('Texto propio para esta red; vacío usa el texto base.'),
  })).min(1).max(10)

  /** Ejecuta una acción que cambia algo y la registra (ok, rechazada o error). */
  async function act(
    tool: string,
    args: Record<string, unknown>,
    run: () => Promise<{ text: string; brandId?: string | null; entity?: string | null; rejected?: string }>,
  ) {
    try {
      const r = await run()
      await logAction(db, { tool, brandId: r.brandId, entity: r.entity, args, result: r.rejected ? 'rejected' : 'ok', error: r.rejected ?? null })
      return text(r.text)
    } catch (err) {
      console.error('[mcp]', tool, err)
      await logAction(db, { tool, args, result: 'error', error: err instanceof Error ? err.message : String(err) })
      return { ...text('No se pudo completar en el Planner. Intenta de nuevo en un momento.'), isError: true }
    }
  }

  async function accountLabels(brandId: string): Promise<Map<string, string>> {
    const { data } = await db.from('social_accounts').select('id, network, display_name').eq('brand_id', brandId)
    return new Map((data ?? []).map((a) => [a.id, `${a.network} ${a.display_name}`]))
  }

  server.registerTool(
    'create_draft',
    {
      title: 'Crear borrador',
      description: 'Crea un borrador (no se publica ni se programa). Devuelve su id y los avisos de cada red. Los archivos deben estar ya en la biblioteca (search_media o import_media_from_url).',
      inputSchema: {
        brand_id: z.uuid(),
        caption: z.string().max(5000).describe('Texto base.'),
        title: z.string().max(200).optional().describe('Nombre corto para reconocerlo en el calendario.'),
        targets: TARGETS,
        media_ids: z.array(z.uuid()).max(20).optional().describe('Archivos en orden (ids de search_media).'),
        date: LOCAL_DATE.optional().describe('Fecha y hora tentativas, en la zona de la marca.'),
        campaign_id: z.uuid().optional().describe('Campaña de contenido (list_campaigns).'),
      },
    },
    (args) => act('create_draft', args, async () => {
      const brand = await brandWith(db, args.brand_id)
      if (!brand) return { text: 'Marca no encontrada.', rejected: 'brand_not_found' }
      const scheduledAt = args.date ? brandLocalToUtc(args.date, brand.timezone) : null
      if (isPast(scheduledAt)) return { text: 'La fecha ya pasó.', brandId: brand.id, rejected: 'past' }
      const mediaIds = args.media_ids ?? []
      const checked = await checkDraft(db, {
        brandId: brand.id, caption: args.caption, mediaIds,
        targets: args.targets.map((t) => ({ accountId: t.account_id, format: t.format, captionOverride: t.caption_override })),
      })
      if (!checked.ok) return { text: checked.error, brandId: brand.id, rejected: checked.error }
      const saved = await saveClaudeDraft(db, {
        brandId: brand.id, postId: null, caption: args.caption, title: args.title ?? null,
        scheduledAt, mediaIds, campaignId: args.campaign_id ?? null,
      }, checked.targets)
      if (!saved.ok) return { text: saved.error, brandId: brand.id, rejected: saved.error }
      const labels = await accountLabels(brand.id)
      const formats = checked.targets.map((t) => `${labels.get(t.accountId) ?? t.network} (${t.format})`).join(', ')
      return {
        brandId: brand.id,
        entity: saved.postId,
        text: [
          `Borrador creado en ${brand.name} · id ${saved.postId}`,
          `Redes: ${formats}`,
          args.date ? `Fecha tentativa: ${args.date} (${brand.timezone})` : 'Sin fecha.',
          formatIssues(checked.issues, labels),
          saved.note ?? '',
          'Para que salga hay que programarlo desde el panel (todavía no se puede desde Claude).',
        ].filter(Boolean).join('\n'),
      }
    }),
  )

  server.registerTool(
    'update_draft',
    {
      title: 'Editar borrador',
      description: 'Cambia un borrador. Solo se mandan los campos a cambiar; lo demás se conserva (incluidas opciones de cada red). Un título vacío conserva el actual (no se puede borrar). No sirve para algo programado o publicado.',
      inputSchema: {
        post_id: z.uuid(),
        caption: z.string().max(5000).optional(),
        title: z.string().max(200).optional().describe('Nuevo nombre corto; vacío conserva el actual.'),
        targets: TARGETS.optional().describe('Reemplaza las redes; las que se mantienen conservan sus opciones.'),
        media_ids: z.array(z.uuid()).max(20).optional(),
        date: LOCAL_DATE.nullable().optional().describe('Nueva fecha tentativa; null la quita.'),
        campaign_id: z.uuid().nullable().optional().describe('null quita la campaña.'),
      },
    },
    (args) => act('update_draft', args, async () => {
      const state = await readDraftState(db, args.post_id)
      if (!state) return { text: 'La publicación no existe o no es visible para tu cuenta.', rejected: 'post_not_found' }
      if (!state.editable) {
        return { text: dbErrorMessage({ message: 'not_a_draft' }), brandId: state.brandId, entity: args.post_id, rejected: 'not_a_draft' }
      }
      const brand = await brandWith(db, state.brandId)
      if (!brand) return { text: 'Marca no encontrada.', rejected: 'brand_not_found' }
      // Solo se revisa una fecha mandada ahora; la que ya tenía el borrador se conserva aunque haya pasado.
      const scheduledAt = args.date === undefined ? state.scheduledAt : args.date === null ? null : brandLocalToUtc(args.date, brand.timezone)
      if (args.date && isPast(scheduledAt)) return { text: 'La fecha ya pasó.', brandId: brand.id, entity: args.post_id, rejected: 'past' }
      const previous = new Map(state.targets.map((t) => [t.accountId, t]))
      const targets = args.targets
        ? args.targets.map((t) => ({
            accountId: t.account_id,
            format: t.format ?? previous.get(t.account_id)?.format,
            captionOverride: t.caption_override ?? previous.get(t.account_id)?.captionOverride,
            options: previous.get(t.account_id)?.options,
          }))
        : state.targets
      const caption = args.caption ?? state.caption
      const mediaIds = args.media_ids ?? state.mediaIds
      const checked = await checkDraft(db, { brandId: brand.id, caption, mediaIds, targets })
      if (!checked.ok) return { text: checked.error, brandId: brand.id, entity: args.post_id, rejected: checked.error }
      const saved = await saveClaudeDraft(db, {
        brandId: brand.id, postId: args.post_id, caption, title: args.title ?? null, scheduledAt, mediaIds,
        // undefined: no tocar; null: quitarla ('' para saveClaudeDraft); un id: ligarla.
        campaignId: args.campaign_id === undefined ? null : (args.campaign_id ?? ''),
      }, checked.targets)
      if (!saved.ok) return { text: saved.error, brandId: brand.id, entity: args.post_id, rejected: saved.error }
      return {
        brandId: brand.id,
        entity: args.post_id,
        text: [`Borrador actualizado · id ${args.post_id}`, formatIssues(checked.issues, await accountLabels(brand.id)), saved.note ?? ''].filter(Boolean).join('\n'),
      }
    }),
  )

  server.registerTool(
    'move_draft',
    {
      title: 'Mover borrador',
      description: 'Cambia la fecha tentativa de un borrador (hora de la marca). No sirve para algo programado.',
      inputSchema: { post_id: z.uuid(), date: LOCAL_DATE.nullable().describe('Nueva fecha; null la quita.') },
    },
    (args) => act('move_draft', args, async () => {
      const state = await readDraftState(db, args.post_id)
      if (!state) return { text: 'La publicación no existe o no es visible para tu cuenta.', rejected: 'post_not_found' }
      const brand = await brandWith(db, state.brandId)
      if (!brand) return { text: 'Marca no encontrada.', rejected: 'brand_not_found' }
      const scheduledAt = args.date === null ? null : brandLocalToUtc(args.date, brand.timezone)
      if (isPast(scheduledAt)) return { text: 'La fecha ya pasó.', brandId: brand.id, entity: args.post_id, rejected: 'past' }
      // Los tipos generados no marcan p_scheduled_at como opcional, pero la función acepta null (quita la fecha).
      const { error } = await db.rpc('move_draft', { p_post_id: args.post_id, p_scheduled_at: scheduledAt as unknown as string })
      if (error) return { text: dbErrorMessage(error), brandId: brand.id, entity: args.post_id, rejected: dbErrorMessage(error) }
      return {
        brandId: brand.id,
        entity: args.post_id,
        text: scheduledAt
          ? `Borrador movido al ${utcToBrandLocal(scheduledAt, brand.timezone).replace('T', ' ')} (${brand.timezone}).`
          : 'Se quitó la fecha del borrador.',
      }
    }),
  )

  server.registerTool(
    'import_media_from_url',
    {
      title: 'Traer archivo desde un enlace',
      description: 'Agrega a la biblioteca de una marca un archivo desde un enlace público https (Drive compartido con "cualquier persona con el enlace", Dropbox o URL directa). JPG, PNG, MP4 o MOV, hasta 300 MB. Tarda unos minutos en procesarse antes de poder programarse.',
      inputSchema: { brand_id: z.uuid(), url: z.url().max(2000).describe('Enlace https público al archivo.') },
    },
    (args) => act('import_media_from_url', args, async () => {
      if (!deps.importMedia) return { text: 'La importación no está disponible en este servidor.', rejected: 'unavailable' }
      // RLS con el token de la persona: si no ve la marca, no puede traer archivos a ella.
      const brand = await brandWith(db, args.brand_id)
      if (!brand) return { text: 'Marca no encontrada.', rejected: 'brand_not_found' }
      const result = await deps.importMedia({ brandId: brand.id, url: args.url })
      if (!result.ok) return { text: result.error, brandId: brand.id, rejected: result.error }
      return {
        brandId: brand.id,
        entity: result.assetId,
        text: `Archivo agregado a la biblioteca de ${brand.name}: ${result.name} (${result.kind === 'video' ? 'video' : 'imagen'}, ${(result.sizeBytes / 1_000_000).toFixed(1)} MB) · id ${result.assetId}. Se está procesando; en uno o dos minutos ya se puede usar en un borrador.`,
      }
    }),
  )

  return server
}
