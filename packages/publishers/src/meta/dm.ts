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
    attachments?: Array<{ type?: unknown; payload?: { url?: unknown } }>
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
