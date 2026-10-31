'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createNotionClient, NotionError, notionErrorMessage } from '@/lib/notion/client'
import { notionToken } from '@/lib/notion/config'
import { importCalendar, summaryText, type SaveResult } from '@/lib/notion/import'
import { createClient } from '@/lib/supabase/server'

export type NotionImportResult = { ok: true; message: string } | { ok: false; error: string }

export async function importFromNotion(brandId: string): Promise<NotionImportResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!isMember) redirect('/auth/signout')

  const token = notionToken()
  const { data: brand } = await supabase.from('brands').select('id, timezone, notion_calendar_id').eq('id', brandId).maybeSingle()
  if (!brand) return { ok: false, error: 'Marca no encontrada.' }
  if (!token || !brand.notion_calendar_id) return { ok: false, error: 'Esta marca no tiene un calendario de Notion configurado.' }

  const { data: accounts } = await supabase.from('social_accounts').select('id, network, status').eq('brand_id', brandId)
  const summary = await importCalendar({
    client: createNotionClient({ token }),
    databaseId: brand.notion_calendar_id,
    accounts: accounts ?? [],
    timezone: brand.timezone,
    now: new Date(),
    linkedDrafts: async () => {
      const { data, error } = await supabase
        .from('posts')
        .select('title, notion_page_id, post_targets(status)')
        .eq('brand_id', brandId)
        .not('notion_page_id', 'is', null)
        .gte('scheduled_at', new Date().toISOString())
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
    console.error(`[notion] falló la lectura: ${summary.failure instanceof NotionError ? summary.failure.code : 'desconocido'}`)
    const done = summary.created + summary.updated > 0 ? ` Alcanzó a traer: ${saved}` : ''
    return { ok: false, error: `${notionErrorMessage(summary.failure)}${done}` }
  }
  return { ok: true, message: saved }
}
