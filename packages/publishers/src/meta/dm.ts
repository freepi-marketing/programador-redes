import { createHmac, timingSafeEqual } from 'node:crypto'
import type { GraphClient } from './graph'

export interface DmButton {
  title: string
  url: string
}

export type IgDmRecipient = { comment_id: string } | { id: string }

export interface SentDm {
  messageId: string | null
}

export type IgStoryTrigger = 'story_reply' | 'story_mention'

export interface IgWebhookStoryEvent {
  igAccountId: string
  externalMessageId: string
  senderIgsid: string
  triggerType: IgStoryTrigger
  storyExternalId: string | null
  text: string
  eventAt: Date
}

export interface IgWebhookCommentEvent {
  igAccountId: string
  externalCommentId: string
  externalPostId: string
  parentExternalId: string | null
  authorName: string | null
  text: string
  commentedAt: Date
}

export interface MetaWebhookDirectMessage {
  network: 'instagram' | 'facebook'
  accountExternalId: string
  participantId: string
  externalMessageId: string
  direction: 'inbound' | 'outbound'
  senderId: string
  text: string
  attachmentType: string | null
  sentAt: Date
}

export interface RemoteDmMessage {
  externalMessageId: string
  senderId: string | null
  senderName: string | null
  direction: 'inbound' | 'outbound'
  text: string
  sentAt: string
}

export interface RemoteConversation {
  externalThreadId: string
  participantId: string
  participantName: string | null
  updatedAt: string
  messages: RemoteDmMessage[]
}

/** Arma el objeto `message` de la API de Mensajería de Instagram (Button Template si hay botones; texto simple si no). */
export function buildIgDmPayload(text: string, buttons: readonly DmButton[]) {
  const cleanText = text.trim()
  if (buttons.length > 0) {
    return {
      attachment: {
        type: 'template',
        payload: {
          template_type: 'button',
          text: cleanText,
          buttons: buttons.slice(0, 3).map((b) => ({
            type: 'web_url',
            url: b.url.trim(),
            title: b.title.trim(),
          })),
        },
      },
    }
  }
  return { text: cleanText }
}

/** Suscribe una página de Facebook a los webhooks de la app para recibir comentarios y mensajes de Instagram en tiempo real. */
export async function subscribePageToWebhook(client: GraphClient, pageId: string, pageToken: string): Promise<boolean> {
  const res = await client.post<{ success?: boolean }>(`${pageId}/subscribed_apps`, {
    subscribed_fields: 'messages,feed',
    access_token: pageToken,
  })
  return res.success === true
}

/** Envía un DM de Instagram (Private Reply vía `comment_id` o respuesta directa vía `id` IGSID). */
export async function sendInstagramDm(
  client: GraphClient,
  opts: {
    accountExternalId: string
    recipient: IgDmRecipient
    text: string
    buttons: readonly DmButton[]
    token: string
  },
): Promise<SentDm> {
  const res = await client.postJson<{ message_id?: string }>(
    `${opts.accountExternalId}/messages`,
    {
      recipient: opts.recipient,
      message: buildIgDmPayload(opts.text, opts.buttons),
    },
    { access_token: opts.token },
  )
  return { messageId: typeof res.message_id === 'string' && res.message_id ? res.message_id : null }
}

/** Envía un mensaje directo de Facebook Messenger dentro de la ventana de 24 h (PSID). */
export async function sendFacebookMessage(
  client: GraphClient,
  opts: {
    pageId: string
    recipientPsid: string
    text: string
    token: string
  },
): Promise<SentDm> {
  const res = await client.postJson<{ message_id?: string }>(
    `${opts.pageId}/messages`,
    {
      messaging_type: 'RESPONSE',
      recipient: { id: opts.recipientPsid },
      message: { text: opts.text.trim() },
    },
    { access_token: opts.token },
  )
  return { messageId: typeof res.message_id === 'string' && res.message_id ? res.message_id : null }
}

/** Obtiene el @username o nombre de un participante (IGSID o PSID) cuando llega un mensaje por webhook sin nombre. */
export async function fetchMetaParticipantName(
  client: GraphClient,
  opts: { network: 'instagram' | 'facebook'; participantId: string; token: string },
): Promise<string | null> {
  try {
    const fields = opts.network === 'instagram' ? 'username,name' : 'name'
    const res = await client.get<{ username?: unknown; name?: unknown }>(opts.participantId, {
      fields,
      access_token: opts.token,
    })
    if (typeof res.username === 'string' && res.username.trim()) return `@${res.username.trim()}`
    if (typeof res.name === 'string' && res.name.trim()) return res.name.trim()
    return null
  } catch {
    return null
  }
}

interface RawGraphConversation {
  id?: string
  updated_time?: string
  participants?: { data?: Array<{ id?: string; name?: string; username?: string }> }
  messages?: {
    data?: Array<{
      id?: string
      message?: string
      created_time?: string
      from?: { id?: string; name?: string; username?: string }
      attachments?: { data?: Array<{ mime_type?: string; name?: string }> }
      shares?: { data?: Array<{ name?: string; description?: string; link?: string }> }
    }>
  }
}

/** Lee las conversaciones recientes de Instagram DM o Facebook Messenger desde Graph API. */
export async function listMetaConversations(
  client: GraphClient,
  opts: {
    network: 'instagram' | 'facebook'
    accountExternalId: string
    /** En Instagram ligado a Página de FB, las conversaciones se consultan sobre el pageId con platform=instagram. */
    pageId?: string | null
    token: string
    limit?: number
  },
): Promise<RemoteConversation[]> {
  const targetId = opts.network === 'instagram' && opts.pageId ? opts.pageId : opts.accountExternalId
  const params: Record<string, string | number | undefined> = {
    fields: 'id,updated_time,participants,messages.limit(10){id,message,from,created_time,attachments,shares}',
    limit: opts.limit ?? 20,
    access_token: opts.token,
  }
  if (opts.network === 'instagram') params.platform = 'instagram'

  const res = await client.get<{ data?: RawGraphConversation[] }>(`${targetId}/conversations`, params)
  const out: RemoteConversation[] = []
  for (const conv of res.data ?? []) {
    if (!conv.id) continue
    const participants = conv.participants?.data ?? []
    const other = participants.find((p) => p.id && p.id !== opts.accountExternalId && p.id !== opts.pageId)
    if (!other?.id) continue
    const participantName = other.username ? `@${other.username}` : other.name ?? null
    const msgs: RemoteDmMessage[] = []
    for (const m of conv.messages?.data ?? []) {
      if (!m.id || !m.created_time) continue
      const fromId = m.from?.id ?? null
      const isOutbound = fromId === opts.accountExternalId || (opts.pageId ? fromId === opts.pageId : false)
      const share = m.shares?.data?.[0]
      const att = m.attachments?.data?.[0]
      let text = (m.message ?? '').trim()
      if (!text && share) {
        text = [share.name, share.description].filter(Boolean).join(' — ').trim()
      }
      if (!text && att) {
        if (att.mime_type?.startsWith('image/')) text = '[Imagen]'
        else if (att.mime_type?.startsWith('video/')) text = '[Video]'
        else if (att.mime_type?.startsWith('audio/')) text = '[Nota de voz]'
        else if (att.name) text = `[${att.name}]`
      }
      if (!text && isOutbound) text = '[Plantilla automática]'
      msgs.push({
        externalMessageId: m.id,
        senderId: fromId,
        senderName: m.from?.username ? `@${m.from.username}` : m.from?.name ?? null,
        direction: isOutbound ? 'outbound' : 'inbound',
        text,
        sentAt: m.created_time,
      })
    }
    msgs.sort((a, b) => a.sentAt.localeCompare(b.sentAt))
    out.push({
      externalThreadId: conv.id,
      participantId: other.id,
      participantName,
      updatedAt: conv.updated_time ?? msgs[msgs.length - 1]?.sentAt ?? new Date().toISOString(),
      messages: msgs,
    })
  }
  return out
}

/** Verifica `X-Hub-Signature-256` (`sha256=<hex>`) con comparación en tiempo constante. */
export function verifyMetaWebhookSignature(rawBody: string | Uint8Array, signatureHeader: string | null, appSecret: string): boolean {
  if (!signatureHeader || !appSecret) return false
  const match = /^sha256=([0-9a-f]{64})$/i.exec(signatureHeader.trim())
  if (!match) return false
  const expected = createHmac('sha256', appSecret).update(rawBody).digest('hex')
  const a = Buffer.from(match[1]!.toLowerCase(), 'utf8')
  const b = Buffer.from(expected, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

interface RawMessagingItem {
  sender?: { id?: unknown }
  recipient?: { id?: unknown }
  timestamp?: unknown
  message?: {
    mid?: unknown
    text?: unknown
    is_echo?: unknown
    is_deleted?: unknown
    is_unsupported?: unknown
    reply_to?: { story?: { id?: unknown; url?: unknown } }
    attachments?: Array<{
      type?: unknown
      title?: unknown
      payload?: {
        url?: unknown
        text?: unknown
        title?: unknown
        buttons?: Array<{ title?: unknown }>
        generic?: { elements?: Array<{ title?: unknown; subtitle?: unknown }> }
      }
    }>
  }
}

/** Extrae solo respuestas y menciones en Historias de Instagram desde el payload del webhook de Meta. */
export function parseInstagramWebhookEvents(payload: unknown): IgWebhookStoryEvent[] {
  if (!payload || typeof payload !== 'object') return []
  const root = payload as { object?: unknown; entry?: unknown }
  if (root.object !== 'instagram' || !Array.isArray(root.entry)) return []

  const events: IgWebhookStoryEvent[] = []
  for (const entry of root.entry) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as { id?: unknown; messaging?: unknown }
    const entryAccountId = typeof e.id === 'string' ? e.id : null
    if (!Array.isArray(e.messaging)) continue

    for (const item of e.messaging as RawMessagingItem[]) {
      const msg = item?.message
      if (!msg || msg.is_echo === true || msg.is_deleted === true || msg.is_unsupported === true) continue
      const mid = typeof msg.mid === 'string' && msg.mid ? msg.mid : null
      const senderId = typeof item.sender?.id === 'string' && item.sender.id ? item.sender.id : null
      const recipientId = typeof item.recipient?.id === 'string' && item.recipient.id ? item.recipient.id : entryAccountId
      if (!mid || !senderId || !recipientId || senderId === recipientId) continue

      const storyReply = msg.reply_to?.story
      const hasStoryMention = Array.isArray(msg.attachments) && msg.attachments.some((a) => a?.type === 'story_mention')
      if (!storyReply && !hasStoryMention) continue

      const triggerType: IgStoryTrigger = storyReply ? 'story_reply' : 'story_mention'
      const storyExternalId = typeof storyReply?.id === 'string' && storyReply.id ? storyReply.id : null
      const ts = typeof item.timestamp === 'number' && Number.isFinite(item.timestamp)
        ? (item.timestamp > 1e12 ? item.timestamp : item.timestamp * 1000)
        : Date.now()

      events.push({
        igAccountId: recipientId,
        externalMessageId: mid,
        senderIgsid: senderId,
        triggerType,
        storyExternalId,
        text: typeof msg.text === 'string' ? msg.text : '',
        eventAt: new Date(ts),
      })
    }
  }
  return events
}

interface RawChangeItem {
  field?: unknown
  value?: {
    id?: unknown
    parent_id?: unknown
    text?: unknown
    from?: { id?: unknown; username?: unknown }
    media?: { id?: unknown }
  }
}

/** Extrae comentarios nuevos de Instagram desde el campo `changes` (`field: "comments"`) del webhook de Meta. */
export function parseInstagramWebhookComments(payload: unknown): IgWebhookCommentEvent[] {
  if (!payload || typeof payload !== 'object') return []
  const root = payload as { object?: unknown; entry?: unknown }
  if (root.object !== 'instagram' || !Array.isArray(root.entry)) return []

  const comments: IgWebhookCommentEvent[] = []
  for (const entry of root.entry) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as { id?: unknown; time?: unknown; changes?: unknown }
    const igAccountId = typeof e.id === 'string' && e.id ? e.id : null
    if (!igAccountId || !Array.isArray(e.changes)) continue
    const ts = typeof e.time === 'number' && Number.isFinite(e.time)
      ? (e.time > 1e12 ? e.time : e.time * 1000)
      : Date.now()

    for (const change of e.changes as RawChangeItem[]) {
      if (change?.field !== 'comments' || !change.value) continue
      const v = change.value
      const commentId = typeof v.id === 'string' && v.id ? v.id : null
      const postId = typeof v.media?.id === 'string' && v.media.id ? v.media.id : null
      const text = typeof v.text === 'string' ? v.text : ''
      if (!commentId || !postId || !text.trim()) continue
      const fromId = typeof v.from?.id === 'string' ? v.from.id : null
      if (fromId && fromId === igAccountId) continue

      comments.push({
        igAccountId,
        externalCommentId: commentId,
        externalPostId: postId,
        parentExternalId: typeof v.parent_id === 'string' && v.parent_id ? v.parent_id : null,
        authorName: typeof v.from?.username === 'string' && v.from.username ? v.from.username : null,
        text,
        commentedAt: new Date(ts),
      })
    }
  }
  return comments
}

export interface IgWebhookStoryInsightEvent {
  igAccountId: string
  externalStoryId: string
  views: number | null
  reach: number | null
  replies: number | null
  tapsForward: number | null
  tapsBack: number | null
  exits: number | null
  eventAt: Date
}

const nonNegMetric = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null

/** Extrae el cierre final de métricas de Historias desde `changes` (`field: "story_insights"`) al vencer a las 24 h. */
export function parseInstagramStoryInsights(payload: unknown): IgWebhookStoryInsightEvent[] {
  if (!payload || typeof payload !== 'object') return []
  const root = payload as { object?: unknown; entry?: unknown }
  if (root.object !== 'instagram' || !Array.isArray(root.entry)) return []

  const results: IgWebhookStoryInsightEvent[] = []
  for (const entry of root.entry) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as { id?: unknown; time?: unknown; changes?: unknown }
    const igAccountId = typeof e.id === 'string' && e.id ? e.id : null
    if (!igAccountId || !Array.isArray(e.changes)) continue
    const ts = typeof e.time === 'number' && Number.isFinite(e.time)
      ? (e.time > 1e12 ? e.time : e.time * 1000)
      : Date.now()

    for (const change of e.changes as { field?: unknown; value?: Record<string, unknown> }[]) {
      if (change?.field !== 'story_insights' || !change.value) continue
      const v = change.value
      const mediaId = typeof v.media_id === 'string' && v.media_id ? v.media_id : null
      if (!mediaId) continue
      results.push({
        igAccountId,
        externalStoryId: mediaId,
        views: nonNegMetric(v.views ?? v.impressions),
        reach: nonNegMetric(v.reach),
        replies: nonNegMetric(v.replies),
        tapsForward: nonNegMetric(v.taps_forward),
        tapsBack: nonNegMetric(v.taps_back),
        exits: nonNegMetric(v.exits),
        eventAt: new Date(ts),
      })
    }
  }
  return results
}

/** Extrae todos los mensajes directos (entrantes y ecos salientes) de Instagram DM y Facebook Messenger. */
export function parseMetaDirectMessages(payload: unknown): MetaWebhookDirectMessage[] {
  if (!payload || typeof payload !== 'object') return []
  const root = payload as { object?: unknown; entry?: unknown }
  const network = root.object === 'instagram' ? 'instagram' : root.object === 'page' ? 'facebook' : null
  if (!network || !Array.isArray(root.entry)) return []

  const messages: MetaWebhookDirectMessage[] = []
  for (const entry of root.entry) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as { id?: unknown; messaging?: unknown }
    const entryAccountId = typeof e.id === 'string' && e.id ? e.id : null
    if (!Array.isArray(e.messaging)) continue

    for (const item of e.messaging as RawMessagingItem[]) {
      const msg = item?.message
      if (!msg || msg.is_deleted === true || msg.is_unsupported === true) continue
      const mid = typeof msg.mid === 'string' && msg.mid ? msg.mid : null
      const senderId = typeof item.sender?.id === 'string' && item.sender.id ? item.sender.id : null
      const recipientId = typeof item.recipient?.id === 'string' && item.recipient.id ? item.recipient.id : null
      if (!mid || !senderId || !recipientId || senderId === recipientId) continue

      const isEcho = msg.is_echo === true || (entryAccountId !== null && senderId === entryAccountId)
      const accountExternalId = isEcho ? senderId : (entryAccountId ?? recipientId)
      const participantId = isEcho ? recipientId : senderId
      if (!accountExternalId || !participantId || accountExternalId === participantId) continue

      const storyReply = msg.reply_to?.story
      const firstAttachment = Array.isArray(msg.attachments) ? msg.attachments[0] : undefined
      const rawAttType = typeof firstAttachment?.type === 'string' && firstAttachment.type ? firstAttachment.type : null
      const attachmentType = storyReply ? 'story_reply' : rawAttType
      let text = typeof msg.text === 'string' ? msg.text : ''
      if (!text.trim() && firstAttachment) {
        const p = firstAttachment.payload
        const tplText =
          (typeof p?.text === 'string' && p.text.trim())
          || (typeof p?.title === 'string' && p.title.trim())
          || (typeof firstAttachment.title === 'string' && firstAttachment.title.trim())
          || (typeof p?.generic?.elements?.[0]?.title === 'string' && p.generic.elements[0].title.trim())
          || ''
        const btnTitles = Array.isArray(p?.buttons)
          ? p.buttons.map((b) => (typeof b?.title === 'string' ? b.title.trim() : '')).filter(Boolean)
          : []
        if (tplText) {
          text = btnTitles.length ? `${tplText}\n[${btnTitles.join(' · ')}]` : tplText
        }
      }
      if (!text.trim() && !attachmentType) continue

      const ts = typeof item.timestamp === 'number' && Number.isFinite(item.timestamp)
        ? (item.timestamp > 1e12 ? item.timestamp : item.timestamp * 1000)
        : Date.now()

      messages.push({
        network,
        accountExternalId,
        participantId,
        externalMessageId: mid,
        direction: isEcho ? 'outbound' : 'inbound',
        senderId,
        text,
        attachmentType,
        sentAt: new Date(ts),
      })
    }
  }
  return messages
}
