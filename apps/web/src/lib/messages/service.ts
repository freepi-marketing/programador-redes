import 'server-only'
import { randomUUID } from 'node:crypto'
import { readSecret, type Db } from '@programador/db'
import {
  GraphError,
  isMetaPermission,
  isMetaRateLimit,
  isMetaTokenError,
  listMetaConversations,
  sanitize,
  sendFacebookMessage,
  sendInstagramDm,
} from '@programador/publishers'
import { instagramClient } from '@/lib/instagram'
import { metaClient } from '@/lib/meta'
import { saveSentDmMessage, upsertMetaDmMessage } from './dedup'
import { recordAccountRateLimit, runWithDmPacing } from './pacer'
import { createClient } from '@/lib/supabase/server'
import {
  DM_TEXT_LIMIT,
  DM_WINDOW_MS,
  dmWindowRemainingHours,
  isDmWindowOpen,
  participantDisplay,
  type DmConversationRow,
  type DmMessageRow,
} from './types'

export {
  DM_TEXT_LIMIT,
  DM_WINDOW_MS,
  dmWindowRemainingHours,
  isDmWindowOpen,
  participantDisplay,
  type DmConversationRow,
  type DmMessageRow,
}

export async function countNewDmConversations(): Promise<number> {
  const supabase = await createClient()
  const { data } = await supabase.rpc('count_new_dm_conversations')
  return Number(data ?? 0)
}

export async function loadDmConversations(
  db: Db,
  filters: { brandId?: string | null; network?: 'instagram' | 'facebook' | null; status?: 'nuevos' | 'todos' | 'respondidos' },
): Promise<DmConversationRow[]> {
  let q = db
    .from('dm_conversations')
    .select('id, social_account_id, brand_id, network, participant_id, participant_name, status, last_message_at, last_inbound_at, last_message_preview, unread_count')
    .order('last_message_at', { ascending: false })
    .limit(60)
  if (filters.brandId) q = q.eq('brand_id', filters.brandId)
  if (filters.network) q = q.eq('network', filters.network)
  if (filters.status === 'nuevos') q = q.eq('status', 'new')
  else if (filters.status === 'respondidos') q = q.eq('status', 'answered')
  const { data } = await q
  return (data ?? []) as DmConversationRow[]
}

export async function loadDmMessages(db: Db, conversationId: string, limit = 40): Promise<DmMessageRow[]> {
  const { data } = await db
    .from('dm_messages')
    .select('id, conversation_id, direction, text, attachment_type, sent_at')
    .eq('conversation_id', conversationId)
    .order('sent_at', { ascending: false })
    .limit(limit)
  return ((data ?? []) as DmMessageRow[]).reverse()
}

export type SendDmResult = { ok: true } | { ok: false; error: string }

/** Envía un mensaje directo a una conversación (IG DM o FB Messenger) y guarda el mensaje saliente. */
export async function sendDirectMessage({
  service,
  conversationId,
  text: rawText,
  userId,
}: {
  service: Db
  conversationId: string
  text: string
  userId: string | null
}): Promise<SendDmResult> {
  const text = rawText.trim()
  if (!text) return { ok: false, error: 'Escribe el mensaje.' }
  if (text.length > DM_TEXT_LIMIT) return { ok: false, error: `El mensaje supera el límite de ${DM_TEXT_LIMIT} caracteres.` }

  const { data: conv } = await service
    .from('dm_conversations')
    .select('id, social_account_id, brand_id, network, participant_id, last_inbound_at')
    .eq('id', conversationId)
    .maybeSingle()
  if (!conv) return { ok: false, error: 'Conversación no encontrada.' }
  if (!isDmWindowOpen(conv.last_inbound_at)) {
    return { ok: false, error: 'Pasaron más de 24 h desde el último mensaje del usuario; Meta exige responder directo desde la app.' }
  }

  const { data: account } = await service
    .from('social_accounts')
    .select('id, network, external_id, status, access_token_secret_id, meta')
    .eq('id', conv.social_account_id)
    .maybeSingle()
  if (!account || account.status !== 'active' || !account.access_token_secret_id) {
    return { ok: false, error: 'Reconecta la cuenta desde su marca para enviar mensajes.' }
  }
  const secretId = account.access_token_secret_id
  const token = await readSecret(service, secretId)
  if (!token) return { ok: false, error: 'Reconecta la cuenta desde su marca para enviar mensajes.' }

  return runWithDmPacing(
    account.id,
    async (): Promise<SendDmResult> => {
      let messageId: string | null = null
      try {
        if (conv.network === 'instagram') {
          const viaInstagram = (account.meta as { login?: unknown } | null)?.login === 'instagram'
          const client = viaInstagram ? instagramClient() : metaClient()
          const sent = await sendInstagramDm(client, {
            accountExternalId: account.external_id,
            recipient: { id: conv.participant_id },
            text,
            buttons: [],
            token,
          })
          messageId = sent.messageId
        } else {
          const sent = await sendFacebookMessage(metaClient(), {
            pageId: account.external_id,
            recipientPsid: conv.participant_id,
            text,
            token,
          })
          messageId = sent.messageId
        }
      } catch (err) {
        if (isMetaTokenError(err)) {
          await service.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', account.id).eq('access_token_secret_id', secretId)
          return { ok: false, error: 'Meta rechazó el token. Reconecta la cuenta desde su marca.' }
        }
        if (isMetaRateLimit(err)) {
          recordAccountRateLimit(account.id)
          return { ok: false, error: 'Meta pidió esperar por exceso de llamadas. Se activó pausa automática de 15 min para proteger la cuenta.' }
        }
        if (isMetaPermission(err)) {
          return { ok: false, error: 'Meta no dio permiso de mensajería para esta cuenta. Reconéctala aceptando los permisos de mensajes.' }
        }
        const detail = err instanceof GraphError ? err.userMessage ?? err.message : err instanceof Error ? err.message : 'error desconocido'
        return { ok: false, error: `Meta rechazó el mensaje: ${sanitize(detail, token)}` }
      }

      const now = new Date().toISOString()
      await saveSentDmMessage(service, {
        conversationId: conv.id,
        socialAccountId: conv.social_account_id,
        brandId: conv.brand_id,
        externalMessageId: messageId ?? `local-${randomUUID()}`,
        senderId: account.external_id,
        text,
        sentAt: now,
        sentBy: userId,
      })

      await service
        .from('dm_conversations')
        .update({
          status: 'answered',
          unread_count: 0,
          last_message_at: now,
          last_message_preview: text.slice(0, 140),
          updated_at: now,
        })
        .eq('id', conv.id)

      return { ok: true }
    },
    { db: service },
  )
}

/** Sincroniza bajo demanda las conversaciones recientes de Meta (IG DM y FB Messenger) para las cuentas activas. */
export async function syncMetaConversations({
  service,
  brandId,
  network,
}: {
  service: Db
  brandId?: string | null
  network?: 'instagram' | 'facebook' | null
}): Promise<{ synced: number; errors: string[] }> {
  let q = service
    .from('social_accounts')
    .select('id, brand_id, network, external_id, display_name, access_token_secret_id, meta')
    .eq('status', 'active')
    .in('network', network ? [network] : ['instagram', 'facebook'])
  if (brandId) q = q.eq('brand_id', brandId)
  const { data: accounts } = await q

  let synced = 0
  const errors: string[] = []
  const now = new Date().toISOString()

  for (const acc of accounts ?? []) {
    if (!acc.access_token_secret_id) continue
    const token = await readSecret(service, acc.access_token_secret_id)
    if (!token) continue
    const meta = (acc.meta ?? {}) as { login?: unknown; page_id?: unknown }
    const viaInstagram = acc.network === 'instagram' && meta.login === 'instagram'
    const pageId = typeof meta.page_id === 'string' ? meta.page_id : null
    const client = viaInstagram ? instagramClient() : metaClient()

    try {
      const remote = await listMetaConversations(client, {
        network: acc.network as 'instagram' | 'facebook',
        accountExternalId: acc.external_id,
        pageId,
        token,
        limit: 15,
      })

      for (const conv of remote) {
        const lastMsg = conv.messages[conv.messages.length - 1]
        const lastInbound = [...conv.messages].reverse().find((m) => m.direction === 'inbound')
        const preview = (lastMsg?.text.trim() || '').slice(0, 140)
        const activeWindow = isDmWindowOpen(lastInbound?.sentAt ?? null)
        const initialStatus = lastMsg?.direction === 'outbound'
          ? 'answered'
          : activeWindow
            ? 'new'
            : 'read'
        const { data: existing } = await service
          .from('dm_conversations')
          .select('id, status')
          .eq('social_account_id', acc.id)
          .eq('participant_id', conv.participantId)
          .maybeSingle()

        let convId = existing?.id ?? null
        if (!convId) {
          const { data: created } = await service
            .from('dm_conversations')
            .insert({
              social_account_id: acc.id,
              brand_id: acc.brand_id,
              network: acc.network,
              participant_id: conv.participantId,
              participant_name: conv.participantName,
              external_thread_id: conv.externalThreadId,
              status: initialStatus,
              last_message_at: lastMsg?.sentAt ?? conv.updatedAt,
              last_inbound_at: lastInbound?.sentAt ?? null,
              last_message_preview: preview,
              unread_count: initialStatus === 'new' ? 1 : 0,
              updated_at: now,
            })
            .select('id')
            .maybeSingle()
          convId = created?.id ?? null
        } else {
          await service
            .from('dm_conversations')
            .update({
              ...(conv.participantName ? { participant_name: conv.participantName } : {}),
              external_thread_id: conv.externalThreadId,
              last_message_at: lastMsg?.sentAt ?? conv.updatedAt,
              ...(lastInbound ? { last_inbound_at: lastInbound.sentAt } : {}),
              ...(preview ? { last_message_preview: preview } : {}),
              updated_at: now,
            })
            .eq('id', convId)
        }

        if (convId && conv.messages.length) {
          const inbound = conv.messages.filter((m) => m.direction === 'inbound')
          const outbound = conv.messages.filter((m) => m.direction === 'outbound')
          if (inbound.length) {
            await service
              .from('dm_messages')
              .upsert(
                inbound.map((m) => ({
                  conversation_id: convId,
                  social_account_id: acc.id,
                  brand_id: acc.brand_id,
                  external_message_id: m.externalMessageId,
                  direction: m.direction,
                  sender_id: m.senderId,
                  text: m.text,
                  sent_at: m.sentAt,
                })),
                { onConflict: 'social_account_id,external_message_id', ignoreDuplicates: true },
              )
          }
          for (const m of outbound) {
            await upsertMetaDmMessage(service, {
              conversationId: convId,
              socialAccountId: acc.id,
              brandId: acc.brand_id,
              externalMessageId: m.externalMessageId,
              direction: 'outbound',
              senderId: m.senderId,
              text: m.text,
              sentAt: m.sentAt,
            })
          }
          synced++
        }
      }
    } catch (err) {
      const detail = err instanceof GraphError ? err.userMessage ?? err.message : err instanceof Error ? err.message : 'error desconocido'
      errors.push(`${acc.display_name}: ${sanitize(detail, token)}`)
    }
  }
  return { synced, errors }
}
