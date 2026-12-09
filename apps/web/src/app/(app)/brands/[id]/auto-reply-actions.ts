'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { Json } from '@programador/db'
import { normalizeDmButtons, parseWordList, ruleErrorMessage, ruleInput, storyRuleInput, testResultText, type DmButton } from '@/lib/comments/rules'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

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

export async function duplicateRule(brandId: string, ruleId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: rule } = await supabase
    .from('comment_rules')
    .select('name, keywords, replies, networks, origin, post_keys, max_length, dm_enabled, dm_text, dm_buttons')
    .eq('id', ruleId)
    .eq('brand_id', brandId)
    .maybeSingle()
  if (!rule) return { error: 'Regla no encontrada.' }
  const copyName = `${rule.name} (copia)`.slice(0, 80)
  const { error } = await supabase.from('comment_rules').insert({
    brand_id: brandId,
    name: copyName,
    keywords: rule.keywords,
    replies: rule.replies,
    networks: rule.networks,
    origin: rule.origin,
    post_keys: rule.post_keys,
    max_length: rule.max_length,
    dm_enabled: rule.dm_enabled,
    dm_text: rule.dm_text,
    dm_buttons: rule.dm_buttons,
    enabled: false,
  })
  if (error) return { error: ruleErrorMessage(error.message) }
  refresh(brandId)
  return {}
}

const BACKFILL_DAYS = 6.9
const BACKFILL_LIMIT = 25

async function findBackfillCandidates(brandId: string, ruleId: string) {
  const supabase = await createClient()
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!isMember) return { error: 'Sin acceso.' as const }
  const service = createService()
  const { data: rule } = await service
    .from('comment_rules')
    .select('id, networks, replies, next_reply, dm_enabled, dm_text, dm_buttons')
    .eq('id', ruleId)
    .eq('brand_id', brandId)
    .maybeSingle()
  if (!rule) return { error: 'Regla no encontrada.' as const }

  const { data: accounts } = await service.from('social_accounts').select('id, network').eq('brand_id', brandId)
  const netByAcc = new Map((accounts ?? []).map((a) => [a.id, a.network as string]))
  const since = new Date(Date.now() - BACKFILL_DAYS * 86_400_000).toISOString()

  const { data: comments, error: cErr } = await service
    .from('post_comments')
    .select('id, social_account_id, external_comment_id, external_post_id, author_name, text, commented_at')
    .eq('brand_id', brandId)
    .eq('is_own', false)
    .neq('status', 'answered')
    .is('auto_state', null)
    .is('dm_state', null)
    .gte('commented_at', since)
    .order('commented_at', { ascending: false })
    .limit(200)
  if (cErr) return { error: 'No se pudieron consultar los comentarios recientes.' as const }

  const list = comments ?? []
  const extIds = list.map((c) => c.external_comment_id)
  const alreadyReplied = new Set<string>()
  if (extIds.length) {
    const { data: own } = await service
      .from('post_comments')
      .select('social_account_id, parent_external_id')
      .eq('brand_id', brandId)
      .eq('is_own', true)
      .in('parent_external_id', extIds)
    for (const o of own ?? []) {
      if (o.parent_external_id) alreadyReplied.add(`${o.social_account_id}:${o.parent_external_id}`)
    }
  }

  const matched: Array<(typeof list)[number] & { network: string }> = []
  for (const c of list) {
    if (alreadyReplied.has(`${c.social_account_id}:${c.external_comment_id}`)) continue
    const network = netByAcc.get(c.social_account_id)
    if (!network) continue
    if (rule.networks && !rule.networks.includes(network)) continue
    const { data: m } = await service.rpc('match_comment_rule', {
      p_brand_id: brandId,
      p_network: network,
      p_is_ad: false,
      p_post_key: `${c.social_account_id}|${c.external_post_id}`,
      p_text: c.text,
      p_at: c.commented_at,
      p_preview: true,
    })
    if (m?.[0]?.rule_id === ruleId) matched.push({ ...c, network })
  }
  return { service, rule, matched }
}

export async function previewBackfillRule(brandId: string, ruleId: string): Promise<{ count?: number; error?: string }> {
  const res = await findBackfillCandidates(brandId, ruleId)
  if ('error' in res) return { error: res.error }
  return { count: res.matched.length }
}

export async function enqueueBackfillRule(brandId: string, ruleId: string): Promise<{ queued?: number; remaining?: number; error?: string }> {
  const res = await findBackfillCandidates(brandId, ruleId)
  if ('error' in res) return { error: res.error }
  const { service, rule, matched } = res
  const batch = matched.slice(0, BACKFILL_LIMIT)
  let nextReply = rule.next_reply
  const replies = rule.replies ?? []
  const now = new Date().toISOString()
  let queued = 0

  for (const c of batch) {
    const author = c.author_name ?? ''
    const fill = (t: string) => t.replaceAll('{nombre}', author).replace(/[ \t]{2,}/g, ' ').trim()
    const patch: {
      auto_rule_id: string
      auto_state?: string
      auto_queued_at?: string
      auto_reply_text?: string
      dm_state?: string
      dm_queued_at?: string
      dm_text?: string
      dm_buttons?: NonNullable<Json>
    } = { auto_rule_id: ruleId }
    if (replies.length > 0) {
      patch.auto_state = 'queued'
      patch.auto_queued_at = now
      patch.auto_reply_text = fill(replies[nextReply % replies.length]!)
      nextReply++
    }
    if (rule.dm_enabled && c.network === 'instagram' && rule.dm_text) {
      patch.dm_state = 'queued'
      patch.dm_queued_at = now
      patch.dm_text = fill(rule.dm_text)
      patch.dm_buttons = rule.dm_buttons
    }
    if (!patch.auto_state && !patch.dm_state) continue
    await service.from('post_comments').update(patch).eq('id', c.id).is('auto_state', null).is('dm_state', null)
    queued++
  }

  if (nextReply !== rule.next_reply) {
    await service.from('comment_rules').update({ next_reply: nextReply }).eq('id', ruleId)
  }
  refresh(brandId)
  return { queued, remaining: Math.max(0, matched.length - queued) }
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
