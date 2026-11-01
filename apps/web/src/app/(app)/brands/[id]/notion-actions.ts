'use server'

import { revalidatePath } from 'next/cache'
import { teamClient } from '@/lib/notion/access'
import { createNotionClient, NotionError, notionErrorMessage } from '@/lib/notion/client'
import { notionToken } from '@/lib/notion/config'
import { parseNotionId } from '@/lib/notion/mapping'
import { createService } from '@/lib/supabase/service'

export type NotionLinkState = { error?: string; message?: string }

const NOT_DATABASE = 'Ese enlace no es de una base de datos de Notion. Abre el calendario como página completa y copia su enlace.'

/** El equipo no puede escribir esta columna: va con service role, después de revisar que es del equipo. */
async function writeCalendar(brandId: string, calendarId: string | null): Promise<boolean> {
  const { data, error } = await createService().from('brands').update({ notion_calendar_id: calendarId }).eq('id', brandId).select('id')
  revalidatePath(`/brands/${brandId}`)
  revalidatePath('/calendar')
  return !error && Boolean(data?.length)
}

export async function linkNotionCalendar(brandId: string, _prev: NotionLinkState, formData: FormData): Promise<NotionLinkState> {
  const supabase = await teamClient()
  const { data: brand } = await supabase.from('brands').select('id').eq('id', brandId).maybeSingle()
  if (!brand) return { error: 'Marca no encontrada.' }
  const token = notionToken()
  if (!token) return { error: 'Falta configurar NOTION_TOKEN en el servidor.' }
  const calendarId = parseNotionId(String(formData.get('calendar') ?? ''))
  if (!calendarId) return { error: 'Pega el enlace de la base de datos de Notion o su id.' }

  try {
    const calendar = await createNotionClient({ token }).readCalendar(calendarId)
    if (!await writeCalendar(brandId, calendarId)) return { error: 'No se pudo guardar el calendario.' }
    const name = calendar.name ? `"${calendar.name}"` : 'El calendario'
    const missing = calendar.missing.length ? ` No tiene ${calendar.missing.join(', ')}: ${calendar.missing.includes('Formato') || calendar.missing.includes('Plataforma') ? 'esas piezas llegan como borradores sin cuentas y se eligen al programar.' : 'no se puede saber qué ya salió.'}` : ''
    return { message: `${name} quedó ligado, usa "${calendar.dateProperty}" como fecha.${missing}` }
  } catch (failure) {
    if (failure instanceof NotionError && failure.code === 'validation_error') return { error: NOT_DATABASE }
    console.error(`[notion] no se pudo validar el calendario: ${failure instanceof NotionError ? failure.code : 'desconocido'}`)
    return { error: notionErrorMessage(failure) }
  }
}

export async function unlinkNotionCalendar(brandId: string): Promise<NotionLinkState> {
  const supabase = await teamClient()
  const { data: brand } = await supabase.from('brands').select('id').eq('id', brandId).maybeSingle()
  if (!brand) return { error: 'Marca no encontrada.' }
  if (!await writeCalendar(brandId, null)) return { error: 'No se pudo quitar el calendario.' }
  return { message: 'Calendario quitado. Los borradores ya traídos se quedan.' }
}
