import type { Db } from '@programador/db'

const DEDUP_WINDOW_MS = 2 * 60_000

/**
 * Meta devuelve un `message_id` distinto al enviar (`new_ig_dm_item:...`) del que manda
 * segundos después por webhook echo o sync (`ig_dm_item:...`).
 * Aquí conciliamos ambos para que no queden mensajes salientes duplicados en la Bandeja.
 */
export async function saveSentDmMessage(
  db: Db,
  msg: {
    conversationId: string
    socialAccountId: string
    brandId: string
    externalMessageId: string
    senderId: string
    text: string
    sentAt: string
    sentBy: string | null
  },
): Promise<void> {
  const ts = new Date(msg.sentAt).getTime()
  const from = new Date(ts - DEDUP_WINDOW_MS).toISOString()
  const to = new Date(ts + DEDUP_WINDOW_MS).toISOString()

  // Si el webhook echo de Meta llegó antes que nuestra respuesta HTTP, solo marcamos sent_by en esa fila.
  const { data: echo } = await db
    .from('dm_messages')
    .select('id')
    .eq('conversation_id', msg.conversationId)
    .eq('direction', 'outbound')
    .is('sent_by', null)
    .eq('text', msg.text)
    .gte('sent_at', from)
    .lte('sent_at', to)
    .order('sent_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (echo?.id) {
    if (msg.sentBy) {
      await db
        .from('dm_messages')
        .update({ brand_id: msg.brandId, conversation_id: msg.conversationId, sent_by: msg.sentBy })
        .eq('id', echo.id)
    }
    return
  }

  await db
    .from('dm_messages')
    .upsert(
      {
        conversation_id: msg.conversationId,
        social_account_id: msg.socialAccountId,
        brand_id: msg.brandId,
        external_message_id: msg.externalMessageId,
        direction: 'outbound',
        sender_id: msg.senderId,
        text: msg.text,
        sent_at: msg.sentAt,
        sent_by: msg.sentBy,
      },
      { onConflict: 'social_account_id,external_message_id', ignoreDuplicates: true },
    )
}

export async function upsertMetaDmMessage(
  db: Db,
  msg: {
    conversationId: string
    socialAccountId: string
    brandId: string
    externalMessageId: string
    direction: 'inbound' | 'outbound'
    senderId: string | null
    text: string
    attachmentType?: string | null
    sentAt: string
  },
): Promise<void> {
  if (msg.direction === 'outbound' && msg.text.trim()) {
    const { data: exact } = await db
      .from('dm_messages')
      .select('id')
      .eq('social_account_id', msg.socialAccountId)
      .eq('external_message_id', msg.externalMessageId)
      .maybeSingle()
    if (exact?.id) return

    const ts = new Date(msg.sentAt).getTime()
    if (!Number.isNaN(ts)) {
      const from = new Date(ts - DEDUP_WINDOW_MS).toISOString()
      const to = new Date(ts + DEDUP_WINDOW_MS).toISOString()
      const { data: local } = await db
        .from('dm_messages')
        .select('id, external_message_id')
        .eq('conversation_id', msg.conversationId)
        .eq('direction', 'outbound')
        .not('sent_by', 'is', null)
        .eq('text', msg.text)
        .gte('sent_at', from)
        .lte('sent_at', to)
        .order('sent_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (local?.id) {
        // Actualizamos al ID canónico de Meta (`ig_dm_item:...`) para que futuros syncs coincidan por conflicto.
        await db
          .from('dm_messages')
          .update({ brand_id: msg.brandId, conversation_id: msg.conversationId, external_message_id: msg.externalMessageId })
          .eq('id', local.id)
        return
      }
    }
  }

  await db
    .from('dm_messages')
    .upsert(
      {
        conversation_id: msg.conversationId,
        social_account_id: msg.socialAccountId,
        brand_id: msg.brandId,
        external_message_id: msg.externalMessageId,
        direction: msg.direction,
        sender_id: msg.senderId,
        text: msg.text,
        ...(msg.attachmentType !== undefined ? { attachment_type: msg.attachmentType } : {}),
        sent_at: msg.sentAt,
      },
      { onConflict: 'social_account_id,external_message_id', ignoreDuplicates: true },
    )
}
