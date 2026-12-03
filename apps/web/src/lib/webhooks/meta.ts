import { timingSafeEqual } from 'node:crypto'
import type { Db } from '@programador/db'
import { parseInstagramWebhookComments, parseInstagramWebhookEvents, verifyMetaWebhookSignature } from '@programador/publishers'

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}

/** Reto de verificación GET de Meta Developers. */
export function handleMetaWebhookVerify(url: URL, verifyToken: string | undefined): Response {
  if (!verifyToken) return new Response('Webhook no configurado', { status: 503 })
  const mode = url.searchParams.get('hub.mode')
  const token = url.searchParams.get('hub.verify_token') ?? ''
  const challenge = url.searchParams.get('hub.challenge') ?? ''
  if (mode === 'subscribe' && challenge && safeEqual(token, verifyToken)) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  return new Response('Forbidden', { status: 403 })
}

/** Recibe eventos POST de Meta, verifica X-Hub-Signature-256 y guarda comentarios y eventos de Historias. */
export async function handleMetaWebhookPost({
  rawBody,
  signature,
  appSecret,
  db,
}: {
  rawBody: string
  signature: string | null
  appSecret: string
  db: Db
}): Promise<Response> {
  if (!verifyMetaWebhookSignature(rawBody, signature, appSecret)) {
    return Response.json({ error: 'invalid_signature' }, { status: 401 })
  }
  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 })
  }

  const events = parseInstagramWebhookEvents(payload)
  const comments = parseInstagramWebhookComments(payload)
  if (!events.length && !comments.length) return Response.json({ ok: true, saved: 0 })

  const accountIds = [...new Set([...events.map((e) => e.igAccountId), ...comments.map((c) => c.igAccountId)])]
  const { data: accounts } = await db
    .from('social_accounts')
    .select('id, brand_id, external_id')
    .eq('network', 'instagram')
    .eq('status', 'active')
    .in('external_id', accountIds)

  const byExternal = new Map<string, { id: string; brand_id: string }>()
  for (const a of accounts ?? []) {
    if (!byExternal.has(a.external_id)) byExternal.set(a.external_id, { id: a.id, brand_id: a.brand_id })
  }

  const storyRows = events.flatMap((e) => {
    const acc = byExternal.get(e.igAccountId)
    if (!acc) return []
    return [{
      social_account_id: acc.id,
      brand_id: acc.brand_id,
      external_message_id: e.externalMessageId,
      sender_igsid: e.senderIgsid,
      trigger_type: e.triggerType,
      story_external_id: e.storyExternalId,
      text: e.text,
      event_at: e.eventAt.toISOString(),
    }]
  })

  const now = new Date().toISOString()
  const commentRows = comments.flatMap((c) => {
    const acc = byExternal.get(c.igAccountId)
    if (!acc) return []
    return [{
      social_account_id: acc.id,
      brand_id: acc.brand_id,
      external_comment_id: c.externalCommentId,
      external_post_id: c.externalPostId,
      parent_external_id: c.parentExternalId,
      author_name: c.authorName,
      text: c.text,
      commented_at: c.commentedAt.toISOString(),
      is_own: false,
      status: 'new',
      synced_at: now,
    }]
  })

  if (storyRows.length) {
    await db
      .from('ig_dm_events')
      .upsert(storyRows, { onConflict: 'social_account_id,external_message_id', ignoreDuplicates: true })
  }
  if (commentRows.length) {
    await db
      .from('post_comments')
      .upsert(commentRows, { onConflict: 'social_account_id,external_comment_id', ignoreDuplicates: true })
  }
  return Response.json({ ok: true, saved: storyRows.length + commentRows.length })
}
