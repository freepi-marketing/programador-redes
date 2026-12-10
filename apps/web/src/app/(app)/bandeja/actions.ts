'use server'

import { revalidatePath } from 'next/cache'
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
