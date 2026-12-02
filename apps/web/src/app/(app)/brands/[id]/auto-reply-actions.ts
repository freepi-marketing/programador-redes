'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { Json } from '@programador/db'
import { normalizeDmButtons, parseWordList, ruleErrorMessage, ruleInput, storyRuleInput, testResultText, type DmButton } from '@/lib/comments/rules'
import { createClient } from '@/lib/supabase/server'

export type RuleFormState = { error?: string; saved?: boolean }
const page = (brandId: string) => `/brands/${brandId}`
const refresh = (brandId: string) => revalidatePath(page(brandId))

export async function setAutoReplies(brandId: string, enabled: boolean): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('brands').update({ auto_replies_enabled: enabled }).eq('id', brandId).select('id')
  if (error || !data?.length) return { error: 'No se pudo cambiar el interruptor.' }
  refresh(brandId)
  return {}
}

export async function saveBlockWords(brandId: string, _prev: { error?: string; saved?: boolean }, form: FormData): Promise<{ error?: string; saved?: boolean }> {
  const words = parseWordList(String(form.get('block_words') ?? ''))
  if (words.length > 100) return { error: 'Son máximo 100 palabras que bloquean.' }
  const supabase = await createClient()
  const { data, error } = await supabase.from('brands').update({ auto_reply_block_words: words }).eq('id', brandId).select('id')
  if (error || !data?.length) return { error: 'No se pudieron guardar las palabras.' }
  refresh(brandId)
  return { saved: true }
}

export async function saveRule(brandId: string, ruleId: string | null, _prev: RuleFormState, form: FormData): Promise<RuleFormState> {
  const parsed = ruleInput(form)
  if (!parsed.ok) return { error: parsed.error }
  const supabase = await createClient()
  const payload = { ...parsed.value, dm_buttons: parsed.value.dm_buttons as unknown as NonNullable<Json> }
  const { error } = ruleId
    ? await supabase.from('comment_rules').update(payload).eq('id', ruleId).eq('brand_id', brandId)
    : await supabase.from('comment_rules').insert({ ...payload, brand_id: brandId })
  if (error) return { error: ruleErrorMessage(error.message) }
  refresh(brandId)
  redirect(`${page(brandId)}#respuestas`)
}

export async function setRuleEnabled(brandId: string, ruleId: string, enabled: boolean): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.from('comment_rules').update({ enabled }).eq('id', ruleId).eq('brand_id', brandId)
  if (error) return { error: 'No se pudo cambiar la regla.' }
  refresh(brandId)
  return {}
}

export async function moveRule(brandId: string, ruleId: string, up: boolean): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('move_comment_rule', { p_rule_id: ruleId, p_up: up })
  if (error) return { error: 'No se pudo mover la regla.' }
  refresh(brandId)
  return {}
}

export async function deleteRule(brandId: string, ruleId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.from('comment_rules').delete().eq('id', ruleId).eq('brand_id', brandId)
  if (error) return { error: 'No se pudo borrar la regla.' }
  refresh(brandId)
  return {}
}

export async function saveStoryRule(brandId: string, ruleId: string | null, _prev: RuleFormState, form: FormData): Promise<RuleFormState> {
  const parsed = storyRuleInput(form)
  if (!parsed.ok) return { error: parsed.error }
  const supabase = await createClient()
  const payload = { ...parsed.value, dm_buttons: parsed.value.dm_buttons as unknown as NonNullable<Json> }
  const { error } = ruleId
    ? await supabase.from('ig_story_rules').update(payload).eq('id', ruleId).eq('brand_id', brandId)
    : await supabase.from('ig_story_rules').insert({ ...payload, brand_id: brandId })
  if (error) return { error: ruleErrorMessage(error.message) }
  refresh(brandId)
  return { saved: true }
}

export async function setStoryRuleEnabled(brandId: string, ruleId: string, enabled: boolean): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.from('ig_story_rules').update({ enabled }).eq('id', ruleId).eq('brand_id', brandId)
  if (error) return { error: 'No se pudo cambiar la regla de historia.' }
  refresh(brandId)
  return {}
}

export async function deleteStoryRule(brandId: string, ruleId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.from('ig_story_rules').delete().eq('id', ruleId).eq('brand_id', brandId)
  if (error) return { error: 'No se pudo borrar la regla de historia.' }
  refresh(brandId)
  return {}
}

export type TestState = { result?: string; reply?: string; dmText?: string; dmButtons?: DmButton[]; error?: string }

/** Caja de prueba: no envía nada. Usa la misma función que el disparador, en modo vista previa. */
export async function testRule(brandId: string, _prev: TestState, form: FormData): Promise<TestState> {
  const text = String(form.get('text') ?? '').trim()
  if (!text) return { error: 'Pega un comentario para probar.' }
  const network = String(form.get('network') ?? 'instagram')
  const isAd = form.get('origin') === 'anuncios'
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('match_comment_rule', {
    p_brand_id: brandId, p_network: network, p_is_ad: isAd, p_post_key: '', p_text: text, p_at: new Date().toISOString(), p_preview: true,
  })
  if (error || !data?.[0]) return { error: 'No se pudo probar.' }
  const { rule_id: ruleId, reason } = data[0]
  const [{ data: rule }, { data: brand }] = await Promise.all([
    ruleId ? supabase.from('comment_rules').select('name, enabled, replies, next_reply, dm_enabled, dm_text, dm_buttons').eq('id', ruleId).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('brands').select('auto_replies_enabled').eq('id', brandId).maybeSingle(),
  ])
  const result = testResultText({ reason, ruleName: rule?.name ?? null, ruleEnabled: rule?.enabled ?? false, brandEnabled: brand?.auto_replies_enabled ?? false })
  const reply = rule && rule.replies.length
    ? rule.replies[rule.next_reply % rule.replies.length]!.replaceAll('{nombre}', 'Ana').replace(/[ \t]{2,}/g, ' ').trim()
    : undefined
  const dmText = rule && rule.dm_enabled && network === 'instagram' && rule.dm_text
    ? rule.dm_text.replaceAll('{nombre}', 'Ana').replace(/[ \t]{2,}/g, ' ').trim()
    : undefined
  const dmButtons = dmText ? normalizeDmButtons(rule?.dm_buttons) : undefined
  return { result, reply, dmText, dmButtons }
}
