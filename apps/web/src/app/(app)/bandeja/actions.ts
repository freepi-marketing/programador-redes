'use server'

import { revalidatePath } from 'next/cache'
import { replyToComment, type ReplyResult } from '@programador/comments'
import { sendReply } from '@/lib/comments/send'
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
