'use server'

import { revalidatePath } from 'next/cache'
import { teamClient } from '@/lib/notion/access'
import { createNotionClient, NotionError, notionErrorMessage } from '@/lib/notion/client'
import { notionToken } from '@/lib/notion/config'
import { importPieces, monthRows, queryMonth, summaryText, type MonthRow, type SaveResult } from '@/lib/notion/import'
import { isMonth, monthRange } from '@/lib/notion/month'
import { brandLocalToUtc, shiftDay } from '@/lib/time'

export type NotionImportResult = { ok: true; message: string } | { ok: false; error: string }
export type NotionMonthResult = { ok: true; rows: MonthRow[] } | { ok: false; error: string; unlinked?: boolean }

const MAX_PIECES = 500
const NOT_LINKED = 'Esta marca no tiene un calendario de Notion configurado.'

async function linkedBrand(supabase: Awaited<ReturnType<typeof teamClient>>, brandId: string) {
  const { data: brand } = await supabase.from('brands').select('id, timezone, notion_calendar_id').eq('id', brandId).maybeSingle()
  const token = notionToken()
  return brand?.notion_calendar_id && token ? { brand, calendarId: brand.notion_calendar_id, token } : null
}

function logFailure(failure: unknown) {
  console.error(`[notion] falló la lectura: ${failure instanceof NotionError ? failure.code : 'desconocido'}`)
}

/** Lista las piezas del mes sin abrir sus cuerpos. */
export async function listNotionMonth(brandId: string, month: string): Promise<NotionMonthResult> {
  const supabase = await teamClient()
  if (!isMonth(month)) return { ok: false, error: 'Mes inválido.' }
  const linked = await linkedBrand(supabase, brandId)
  if (!linked) return { ok: false, error: NOT_LINKED, unlinked: true }
  try {
    const client = createNotionClient({ token: linked.token })
    const pages = await queryMonth(client, await client.readCalendar(linked.calendarId), month)
    const { data: posts, error } = pages.length
      ? await supabase
        .from('posts')
        .select('notion_page_id, updated_at, notion_synced_at, post_targets(status)')
        // Lo que está en la papelera cuenta como "ya está en Planner": no se vuelve a importar en silencio.
        .eq('brand_id', brandId)
        .in('notion_page_id', pages.map((p) => p.id))
      : { data: [], error: null }
    if (error) return { ok: false, error: 'No se pudo revisar qué piezas ya están en Planner.' }
    return { ok: true, rows: monthRows({ pages, posts: posts ?? [], month, timezone: linked.brand.timezone, now: new Date() }) }
  } catch (failure) {
    logFailure(failure)
    return { ok: false, error: notionErrorMessage(failure) }
  }
}

/** Trae las piezas elegidas; Notion vuelve a decir qué pertenece al calendario y al mes. */
export async function importNotionPieces(brandId: string, month: string, pageIds: string[]): Promise<NotionImportResult> {
  const supabase = await teamClient()
  if (!isMonth(month) || !Array.isArray(pageIds) || !pageIds.length || pageIds.length > MAX_PIECES || pageIds.some((id) => typeof id !== 'string')) {
    return { ok: false, error: 'Elige al menos una pieza del mes.' }
  }
  const linked = await linkedBrand(supabase, brandId)
  if (!linked) return { ok: false, error: NOT_LINKED }
  const { timezone } = linked.brand

  const { data: accounts } = await supabase.from('social_accounts').select('id, network, status').eq('brand_id', brandId)
  const { first, last } = monthRange(month)
  const summary = await importPieces({
    client: createNotionClient({ token: linked.token }),
    databaseId: linked.calendarId,
    month,
    pageIds,
    accounts: accounts ?? [],
    timezone,
    now: new Date(),
    linkedDrafts: async () => {
      const nowIso = new Date().toISOString()
      const monthStart = brandLocalToUtc(`${first}T00:00`, timezone)
      const { data, error } = await supabase
        .from('posts')
        .select('title, notion_page_id, post_targets(status)')
        .eq('brand_id', brandId)
        .is('deleted_at', null)
        .not('notion_page_id', 'is', null)
        .gte('scheduled_at', monthStart > nowIso ? monthStart : nowIso)
        .lt('scheduled_at', brandLocalToUtc(`${shiftDay(last, 1)}T00:00`, timezone))
      if (error) throw error
      return (data ?? [])
        .filter((p) => p.post_targets.every((t) => t.status === 'draft'))
        .map((p) => ({ pageId: p.notion_page_id!, title: p.title }))
    },
    save: async ({ pageId, title, caption, scheduledAt, targets }) => {
      const { data, error } = await supabase.rpc('import_notion_draft', {
        p_brand_id: brandId,
        p_notion_page_id: pageId,
        // Puede ser null (pieza sin nombre); el tipo generado no lo refleja.
        p_title: title as string,
        p_base_caption: caption,
        p_targets: targets as never,
        p_scheduled_at: scheduledAt,
      })
      if (error) {
        console.error(`[notion] no se pudo guardar la pieza ${pageId}: ${error.message}`)
        throw error
      }
      return data as SaveResult
    },
  })

  revalidatePath('/calendar')
  revalidatePath('/pendientes')
  const saved = summaryText(summary)
  if (summary.failure !== undefined) {
    logFailure(summary.failure)
    const done = summary.created + summary.updated > 0 ? ` Alcanzó a traer: ${saved}` : ''
    return { ok: false, error: `${notionErrorMessage(summary.failure)}${done}` }
  }
  return { ok: true, message: saved }
}
