'use server'

import { revalidatePath } from 'next/cache'
import { getMyRole } from '@/lib/auth/server-role'
import { sendDirectMessage, syncMetaConversations, type SendDmResult } from '@/lib/messages/service'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

function refresh() {
  revalidatePath('/', 'layout')
  revalidatePath('/bandeja/mensajes')
}

export async function sendDmReplyAction(conversationId: string, text: string): Promise<SendDmResult> {
  const role = await getMyRole()
  if (role !== 'admin' && role !== 'community') return { ok: false, error: 'No tienes acceso a mensajes.' }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const result = await sendDirectMessage({ service: createService(), conversationId, text, userId: user?.id ?? null })
  if (result.ok) refresh()
  return result
}

export async function markDmReadAction(conversationId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('mark_dm_conversation_read', { p_id: conversationId })
  if (error) return { error: 'No se pudo marcar como leída.' }
  refresh()
  return {}
}

export async function syncDmsAction(brandId: string | null, network: 'instagram' | 'facebook' | null): Promise<{ synced: number; errors: string[] }> {
  const role = await getMyRole()
  if (role !== 'admin' && role !== 'community') return { synced: 0, errors: ['No tienes acceso a mensajes.'] }
  const res = await syncMetaConversations({ service: createService(), brandId, network })
  refresh()
  return res
}
