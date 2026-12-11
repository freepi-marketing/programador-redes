'use server'

import { revalidatePath } from 'next/cache'
import type { Json } from '@programador/db'
import { moderateComment, replyToComment, type ModerateAction, type ModerateResult, type ReplyResult } from '@programador/comments'
import { runModeration, sendReply } from '@/lib/comments/send'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

function refresh() {
  // También el contador del menú.
  revalidatePath('/', 'layout')
}

export async function sendCommentReply(commentId: string, text: string, allowAgain = false): Promise<ReplyResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!user || !isMember) return { ok: false, error: 'No tienes acceso a la bandeja.' }
  const result = await replyToComment({ service: createService(), send: sendReply }, { commentId, text, userId: user.id, allowAgain })
  if (result.ok) refresh()
  return result
}

export async function markCommentRead(commentId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('mark_comment_read', { p_id: commentId })
  if (error) return { error: 'No se pudo marcar como leído.' }
  refresh()
  return {}
}

export async function markAllCommentsRead({ brandId, network }: { brandId: string | null; network: string | null }): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!user || !isMember) return { ok: false, error: 'No tienes acceso a la bandeja.' }
  const service = createService()
  let accountIds: string[] | null = null
  if (network) {
    let accQ = service.from('social_accounts').select('id').eq('network', network as 'instagram' | 'facebook' | 'tiktok')
    if (brandId) accQ = accQ.eq('brand_id', brandId)
    const { data: accs, error: accErr } = await accQ
    if (accErr) return { ok: false, error: 'No se pudieron consultar las cuentas.' }
    accountIds = (accs ?? []).map((a) => a.id)
    if (!accountIds.length) return { ok: true, count: 0 }
  }
  let q = service.from('post_comments').update({ status: 'read' }).eq('is_own', false).eq('status', 'new')
  if (brandId) q = q.eq('brand_id', brandId)
  if (accountIds) q = q.in('social_account_id', accountIds)
  const { data, error } = await q.select('id')
  if (error) return { ok: false, error: 'No se pudieron marcar como leídos.' }
  refresh()
  return { ok: true, count: data?.length ?? 0 }
}

async function runCommentModeration(commentId: string, action: ModerateAction): Promise<ModerateResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!user || !isMember) return { ok: false, error: 'No tienes acceso a la bandeja.' }
  const result = await moderateComment({ service: createService(), run: runModeration }, { commentId, action })
  if (result.ok) refresh()
  return result
}

export async function deleteComment(commentId: string): Promise<ModerateResult> {
  return runCommentModeration(commentId, 'delete')
}

export async function hideComment(commentId: string): Promise<ModerateResult> {
  return runCommentModeration(commentId, 'hide')
}

const IG_DM_WINDOW_MS = 7 * 86_400_000

export type TriggerRuleResult = { ok: true; warning?: string } | { ok: false; error: string }

/** Encola manualmente una regla (respuesta pública y/o DM) sobre un comentario puntual de la Bandeja. */
export async function triggerCommentRule(commentId: string, ruleId: string): Promise<TriggerRuleResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!user || !isMember) return { ok: false, error: 'No tienes acceso a la bandeja.' }

  const service = createService()
  const { data: comment } = await service
    .from('post_comments')
    .select('id, brand_id, social_account_id, author_name, commented_at, is_own, auto_state, dm_state')
    .eq('id', commentId)
    .maybeSingle()
  if (!comment) return { ok: false, error: 'Comentario no encontrado.' }
  if (comment.is_own) return { ok: false, error: 'No se puede mandar una automatización a una respuesta de la marca.' }
  if (
    comment.auto_state === 'queued'
    || comment.auto_state === 'sending'
    || comment.dm_state === 'queued'
    || comment.dm_state === 'sending'
  ) {
    return { ok: false, error: 'Este comentario ya tiene una automatización en curso.' }
  }

  const [{ data: account }, { data: rule }] = await Promise.all([
    service
      .from('social_accounts')
      .select('id, network, external_id, status')
      .eq('id', comment.social_account_id)
      .maybeSingle(),
    service
      .from('comment_rules')
      .select('id, brand_id, name, replies, next_reply, dm_enabled, dm_text, dm_buttons, networks')
      .eq('id', ruleId)
      .maybeSingle(),
  ])
  if (!account) return { ok: false, error: 'Cuenta no encontrada.' }
  if (account.status !== 'active') return { ok: false, error: 'Reconecta la cuenta desde su marca antes de enviar.' }
  if (!rule) return { ok: false, error: 'Automatización no encontrada.' }

  if (rule.brand_id !== comment.brand_id) {
    const { data: shared } = await service
      .from('social_accounts')
      .select('id')
      .eq('brand_id', rule.brand_id)
      .eq('network', account.network)
      .eq('external_id', account.external_id)
      .maybeSingle()
    if (!shared) return { ok: false, error: 'Esta automatización pertenece a otra marca.' }
  }

  if (rule.networks && !rule.networks.includes(account.network)) {
    return { ok: false, error: 'Esta automatización no aplica para esta red.' }
  }

  const replies = rule.replies ?? []
  const willReply = replies.length > 0
  const wantsDm = Boolean(rule.dm_enabled && rule.dm_text && account.network === 'instagram')
  const dmExpired = wantsDm && Date.now() - new Date(comment.commented_at).getTime() > IG_DM_WINDOW_MS
  const willDm = wantsDm && !dmExpired

  if (!willReply && dmExpired) {
    return { ok: false, error: 'Instagram solo permite enviar DM a comentarios de los últimos 7 días.' }
  }
  if (!willReply && !willDm) {
    return { ok: false, error: 'Esta automatización no tiene respuesta pública ni DM configurados para esta red.' }
  }

  const author = comment.author_name ?? ''
  const fill = (t: string) => t.replaceAll('{nombre}', author).replace(/[ \t]{2,}/g, ' ').trim()
  const now = new Date().toISOString()

  const patch: {
    auto_rule_id: string
    auto_state?: string
    auto_queued_at?: string
    auto_reply_text?: string
    auto_error?: string | null
    dm_state?: string
    dm_queued_at?: string
    dm_text?: string
    dm_buttons?: NonNullable<Json>
    dm_error?: string | null
  } = { auto_rule_id: rule.id }

  if (willReply) {
    patch.auto_state = 'queued'
    patch.auto_queued_at = now
    patch.auto_reply_text = fill(replies[rule.next_reply % replies.length]!)
    patch.auto_error = null
  }
  if (willDm && rule.dm_text) {
    patch.dm_state = 'queued'
    patch.dm_queued_at = now
    patch.dm_text = fill(rule.dm_text)
    patch.dm_buttons = rule.dm_buttons
    patch.dm_error = null
  }

  const { error: updateError } = await service.from('post_comments').update(patch).eq('id', commentId)
  if (updateError) return { ok: false, error: 'No se pudo encolar la automatización.' }

  if (willReply) {
    await service.from('comment_rules').update({ next_reply: rule.next_reply + 1 }).eq('id', rule.id)
  }

  refresh()
  return dmExpired
    ? { ok: true, warning: 'Se encoló la respuesta pública. El DM no aplica porque el comentario tiene más de 7 días.' }
    : { ok: true }
}
