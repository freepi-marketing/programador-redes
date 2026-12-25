'use server'

import { revalidatePath } from 'next/cache'
import { loadCollaboratorSuggestions, loadMediaByIds, loadVideoUrl, type LibraryItem } from '@/lib/posts/queries'
import { createClient } from '@/lib/supabase/server'

/** Estado actual de archivos recién subidos (RLS limita a las marcas del equipo). */
export async function refreshMedia(brandId: string, ids: string[]): Promise<LibraryItem[]> {
  return loadMediaByIds(brandId, ids.slice(0, 20))
}

/** Colaboradores de Instagram más usados de la marca (RLS limita a las marcas del equipo). */
export async function collaboratorSuggestions(brandId: string): Promise<string[]> {
  return loadCollaboratorSuggestions(brandId)
}

/** Video del reel para elegir el cuadro de portada. */
export async function videoUrl(brandId: string, mediaId: string): Promise<string | null> {
  return loadVideoUrl(brandId, mediaId)
}

export interface QuickStoryRule {
  id: string
  name: string
  triggerType: 'story_reply' | 'story_mention'
  keywords: string[] | null
  dmText: string
  enabled: boolean
}

/** Reglas de DM en Historias de la marca (para ver/activar desde el editor de Story). */
export async function listBrandStoryRules(brandId: string): Promise<QuickStoryRule[]> {
  const supabase = await createClient()
  const { data } = await supabase
    .from('ig_story_rules')
    .select('id, name, trigger_type, keywords, dm_text, enabled')
    .eq('brand_id', brandId)
    .order('position')
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    triggerType: r.trigger_type as 'story_reply' | 'story_mention',
    keywords: r.keywords,
    dmText: r.dm_text,
    enabled: r.enabled,
  }))
}

/** Crea y activa una regla rápida de DM al responder una historia con palabra clave. */
export async function createQuickStoryRule(input: {
  brandId: string
  keyword: string
  dmText: string
  buttonTitle?: string
  buttonUrl?: string
}): Promise<{ ok: true; rule: QuickStoryRule } | { ok: false; error: string }> {
  const keywords = input.keyword
    .split(/[\n,]/)
    .map((w) => w.trim())
    .filter(Boolean)
  const dmText = input.dmText.trim()
  if (!dmText) return { ok: false, error: 'Escribe el mensaje del DM automático.' }
  const btnTitle = input.buttonTitle?.trim() ?? ''
  const btnUrl = input.buttonUrl?.trim() ?? ''
  if ((btnTitle && !btnUrl) || (!btnTitle && btnUrl)) {
    return { ok: false, error: 'Completa el texto y el enlace del botón (o deja ambos vacíos).' }
  }
  const dmButtons = btnTitle && btnUrl ? [{ title: btnTitle.slice(0, 20), url: btnUrl }] : []
  const name = keywords.length ? `Historia: ${keywords[0]}`.slice(0, 80) : 'Respuesta a historia'

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('ig_story_rules')
    .insert({
      brand_id: input.brandId,
      name,
      trigger_type: 'story_reply',
      keywords: keywords.length ? keywords : null,
      dm_text: dmText,
      dm_buttons: dmButtons,
      enabled: true,
    })
    .select('id, name, trigger_type, keywords, dm_text, enabled')
    .single()
  if (error || !data) {
    return { ok: false, error: error?.message.includes('rule_dm_bad_button') ? 'El botón debe tener hasta 20 caracteres y una URL válida (https://...).' : 'No se pudo guardar la regla.' }
  }
  revalidatePath(`/brands/${input.brandId}`)
  return {
    ok: true,
    rule: {
      id: data.id,
      name: data.name,
      triggerType: data.trigger_type as 'story_reply' | 'story_mention',
      keywords: data.keywords,
      dmText: data.dm_text,
      enabled: data.enabled,
    },
  }
}

/** Prende o apaga una regla de DM en Historias desde el editor de Story. */
export async function toggleQuickStoryRule(brandId: string, ruleId: string, enabled: boolean): Promise<boolean> {
  const supabase = await createClient()
  const { error } = await supabase.from('ig_story_rules').update({ enabled }).eq('id', ruleId).eq('brand_id', brandId)
  if (error) return false
  revalidatePath(`/brands/${brandId}`)
  return true
}
