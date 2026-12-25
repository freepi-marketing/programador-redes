import { timingSafeEqual } from 'node:crypto'
import type { Db } from '@programador/db'
import { parseInstagramStoryInsights, parseInstagramWebhookComments, parseInstagramWebhookEvents, parseMetaDirectMessages, verifyMetaWebhookSignature } from '@programador/publishers'
import { upsertMetaDmMessage } from '@/lib/messages/dedup'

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

export type ParticipantResolver = (input: {
  network: 'instagram' | 'facebook'
  accountId: string
  participantId: string
}) => Promise<string | null>

/** Recibe eventos POST de Meta, verifica X-Hub-Signature-256 y guarda comentarios, Historias y mensajes directos. */
export async function handleMetaWebhookPost({
  rawBody,
  signature,
  appSecret,
  db,
  resolveParticipant,
}: {
  rawBody: string
  signature: string | null
  appSecret: string
  db: Db
  resolveParticipant?: ParticipantResolver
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
  const storyInsights = parseInstagramStoryInsights(payload)
  const directMessages = parseMetaDirectMessages(payload)
  if (!events.length && !comments.length && !storyInsights.length && !directMessages.length) return Response.json({ ok: true, saved: 0 })

  const igAccountIds = [...new Set([
    ...events.map((e) => e.igAccountId),
    ...comments.map((c) => c.igAccountId),
    ...storyInsights.map((s) => s.igAccountId),
    ...directMessages.filter((m) => m.network === 'instagram').map((m) => m.accountExternalId),
  ])]
  const fbAccountIds = [...new Set(directMessages.filter((m) => m.network === 'facebook').map((m) => m.accountExternalId))]

  const accountLookup = new Map<string, { id: string; brand_id: string }>()
  if (igAccountIds.length) {
    const { data: igAccs } = await db
      .from('social_accounts')
      .select('id, brand_id, external_id')
      .eq('network', 'instagram')
      .eq('status', 'active')
      .in('external_id', igAccountIds)
    for (const a of igAccs ?? []) {
      const key = `instagram:${a.external_id}`
      if (!accountLookup.has(key)) accountLookup.set(key, { id: a.id, brand_id: a.brand_id })
    }
  }
  if (fbAccountIds.length) {
    const { data: fbAccs } = await db
      .from('social_accounts')
      .select('id, brand_id, external_id')
      .eq('network', 'facebook')
      .eq('status', 'active')
      .in('external_id', fbAccountIds)
    for (const a of fbAccs ?? []) {
      const key = `facebook:${a.external_id}`
      if (!accountLookup.has(key)) accountLookup.set(key, { id: a.id, brand_id: a.brand_id })
    }
  }

  const storyRows = events.flatMap((e) => {
    const acc = accountLookup.get(`instagram:${e.igAccountId}`)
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
    const acc = accountLookup.get(`instagram:${c.igAccountId}`)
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

  let savedStoryInsights = 0
  if (storyInsights.length) {
    const insightRows = storyInsights.flatMap((s) => {
      const acc = accountLookup.get(`instagram:${s.igAccountId}`)
      if (!acc) return []
      // Al vencer a las 24 h, estimamos published_at como eventAt - 24 h si no la habíamos capturado en vivo.
      const fallbackPublished = new Date(s.eventAt.getTime() - 24 * 3600_000).toISOString()
      return [{
        social_account_id: acc.id,
        brand_id: acc.brand_id,
        external_story_id: s.externalStoryId,
        published_at: fallbackPublished,
        views: s.views,
        reach: s.reach,
        replies: s.replies,
        taps_forward: s.tapsForward,
        taps_back: s.tapsBack,
        exits: s.exits,
        source: 'webhook',
        synced_at: now,
      }]
    })
    if (insightRows.length) {
      // Conserva miniatura y fecha real si el worker ya había leído la historia en vivo antes de vencer.
      const existingByKey = new Map<string, Record<string, unknown>>()
      const accountIds = [...new Set(insightRows.map((r) => r.social_account_id))]
      const storyIds = [...new Set(insightRows.map((r) => r.external_story_id))]
      const selectRes = await db
        .from('ig_story_insights')
        .select('social_account_id, external_story_id, media_type, thumbnail_url, published_at, views, reach, replies, taps_forward, taps_back, exits')
        .in('social_account_id', accountIds)
        .in('external_story_id', storyIds)
      for (const row of (selectRes?.data ?? []) as Record<string, unknown>[]) {
        existingByKey.set(`${row.social_account_id}:${row.external_story_id}`, row)
      }
      const merged = insightRows.map((r) => {
        const prev = existingByKey.get(`${r.social_account_id}:${r.external_story_id}`)
        if (!prev) return r
        return {
          ...r,
          media_type: (prev.media_type as string | null) ?? null,
          thumbnail_url: (prev.thumbnail_url as string | null) ?? null,
          published_at: (prev.published_at as string | null) ?? r.published_at,
          views: r.views ?? (prev.views as number | null) ?? null,
          reach: r.reach ?? (prev.reach as number | null) ?? null,
          replies: r.replies ?? (prev.replies as number | null) ?? null,
          taps_forward: r.taps_forward ?? (prev.taps_forward as number | null) ?? null,
          taps_back: r.taps_back ?? (prev.taps_back as number | null) ?? null,
          exits: r.exits ?? (prev.exits as number | null) ?? null,
        }
      })
      await db
        .from('ig_story_insights')
        .upsert(merged as never, { onConflict: 'social_account_id,external_story_id' })
      savedStoryInsights = merged.length
    }
  }

  let savedDms = 0
  for (const m of directMessages) {
    const acc = accountLookup.get(`${m.network}:${m.accountExternalId}`)
    if (!acc) continue
    const sentIso = m.sentAt.toISOString()
    const preview = (m.text.trim() || (m.attachmentType ? `[${m.attachmentType}]` : '')).slice(0, 140)
    const { data: existing } = await db
      .from('dm_conversations')
      .select('id, unread_count, last_inbound_at, participant_name')
      .eq('social_account_id', acc.id)
      .eq('participant_id', m.participantId)
      .maybeSingle()

    // Solo consultamos el perfil en Meta cuando la persona nos escribe (inbound); en echos salientes ahorramos cuota de Graph API.
    const resolvedName = m.direction === 'inbound' && !existing?.participant_name && resolveParticipant
      ? await resolveParticipant({ network: m.network, accountId: acc.id, participantId: m.participantId }).catch(() => null)
      : null

    let convId = existing?.id ?? null
    if (!convId) {
      const { data: created } = await db
        .from('dm_conversations')
        .insert({
          social_account_id: acc.id,
          brand_id: acc.brand_id,
          network: m.network,
          participant_id: m.participantId,
          participant_name: resolvedName,
          status: m.direction === 'inbound' ? 'new' : 'answered',
          last_message_at: sentIso,
          last_inbound_at: m.direction === 'inbound' ? sentIso : null,
          last_message_preview: preview,
          unread_count: m.direction === 'inbound' ? 1 : 0,
          updated_at: now,
        })
        .select('id')
        .maybeSingle()
      convId = created?.id ?? null
    } else {
      await db
        .from('dm_conversations')
        .update({
          ...(resolvedName ? { participant_name: resolvedName } : {}),
          status: m.direction === 'inbound' ? 'new' : 'answered',
          last_message_at: sentIso,
          ...(m.direction === 'inbound' ? { last_inbound_at: sentIso } : {}),
          last_message_preview: preview,
          unread_count: m.direction === 'inbound' ? (existing?.unread_count ?? 0) + 1 : 0,
          updated_at: now,
        })
        .eq('id', convId)
    }

    if (convId) {
      await upsertMetaDmMessage(db, {
        conversationId: convId,
        socialAccountId: acc.id,
        brandId: acc.brand_id,
        externalMessageId: m.externalMessageId,
        direction: m.direction,
        senderId: m.senderId,
        text: m.text,
        attachmentType: m.attachmentType,
        sentAt: sentIso,
      })
      savedDms++
    }
  }

  return Response.json({ ok: true, saved: storyRows.length + commentRows.length + savedStoryInsights + savedDms })
}
