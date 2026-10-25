import { classifyMetaError } from '../meta/errors'
import type { GraphClient } from '../meta/graph'
import type { Checkpoint, PublishResult, Publisher } from '../types'
import { INSTAGRAM_FORMATS, validateInstagram } from './rules'

type State =
  | { step: 'children'; childIds: string[]; polls: number }
  | { step: 'container'; containerId: string; polls: number }
  | { step: 'published'; mediaId: string }

const POLL_SEC = 30
const MAX_POLLS = 30 // 15 minutos procesando

const pending = (state: State, retryInSec: number): PublishResult => ({ kind: 'pending', checkpoint: state as unknown as Checkpoint, retryInSec })
const restart = (message: string): PublishResult => ({ kind: 'error', category: 'transient', message, restart: true })
const unprocessable = (detail?: string): PublishResult => ({
  kind: 'error', category: 'content', message: `Instagram no pudo procesar el archivo${detail ? `: ${detail}` : '.'}`,
})

export function createInstagramPublisher(graph: GraphClient): Publisher {
  return {
    network: 'instagram',
    formats: INSTAGRAM_FORMATS,
    validate: validateInstagram,

    async publish(target, ctx, checkpoint) {
      const tok = { access_token: ctx.accessToken }
      const state = checkpoint as unknown as State | null

      const statusOf = (id: string) => graph.get<{ status_code?: string; status?: string }>(id, { ...tok, fields: 'status_code,status' })

      async function start(): Promise<PublishResult> {
        if (target.format === 'carousel') {
          const childIds: string[] = []
          for (const m of target.media) {
            const child = await graph.post<{ id: string }>(`${ctx.accountId}/media`, {
              ...tok,
              is_carousel_item: true,
              ...(m.kind === 'image' ? { image_url: m.url } : { media_type: 'VIDEO', video_url: m.url }),
            })
            childIds.push(child.id)
          }
          return pending({ step: 'children', childIds, polls: 0 }, target.media.some((m) => m.kind === 'video') ? POLL_SEC : 0)
        }
        const m = target.media[0]
        const params =
          target.format === 'post'
            ? { image_url: m.url, caption: target.caption }
            : target.format === 'reel'
              ? { media_type: 'REELS', video_url: m.url, caption: target.caption, share_to_feed: target.options.shareToFeed !== false }
              : { media_type: 'STORIES', ...(m.kind === 'image' ? { image_url: m.url } : { video_url: m.url }) }
        const container = await graph.post<{ id: string }>(`${ctx.accountId}/media`, { ...tok, ...params })
        return pending({ step: 'container', containerId: container.id, polls: 0 }, m.kind === 'video' ? POLL_SEC : 0)
      }

      async function advanceChildren(s: Extract<State, { step: 'children' }>): Promise<PublishResult> {
        const statuses = await Promise.all(s.childIds.map(statusOf))
        const expired = statuses.find((r) => r.status_code === 'EXPIRED')
        if (expired) return restart('Un elemento del carrusel venció en Instagram; se volverá a crear.')
        const failed = statuses.find((r) => r.status_code === 'ERROR')
        if (failed) return unprocessable(failed.status)
        if (!statuses.every((r) => r.status_code === 'FINISHED')) {
          return s.polls + 1 >= MAX_POLLS
            ? restart('Instagram tardó demasiado en procesar el carrusel.')
            : pending({ ...s, polls: s.polls + 1 }, POLL_SEC)
        }
        const parent = await graph.post<{ id: string }>(`${ctx.accountId}/media`, {
          ...tok, media_type: 'CAROUSEL', children: s.childIds.join(','), caption: target.caption,
        })
        return pending({ step: 'container', containerId: parent.id, polls: 0 }, 0)
      }

      async function advanceContainer(s: Extract<State, { step: 'container' }>): Promise<PublishResult> {
        const r = await statusOf(s.containerId)
        switch (r.status_code) {
          case 'FINISHED': {
            const media = await graph.post<{ id: string }>(`${ctx.accountId}/media_publish`, { ...tok, creation_id: s.containerId })
            return pending({ step: 'published', mediaId: media.id }, 0)
          }
          case 'PUBLISHED':
            return recoverPublished()
          case 'ERROR':
            return unprocessable(r.status)
          case 'EXPIRED':
            return restart('El contenedor de Instagram venció; se volverá a crear.')
          default:
            return s.polls + 1 >= MAX_POLLS
              ? restart('Instagram tardó demasiado en procesar el archivo.')
              : pending({ ...s, polls: s.polls + 1 }, POLL_SEC)
        }
      }

      // El contenedor ya se publicó pero no alcanzamos a guardar el id (p. ej. el worker se reinició).
      async function recoverPublished(): Promise<PublishResult> {
        const edge = target.format === 'story' ? 'stories' : 'media'
        const recent = await graph.get<{ data: { id: string; caption?: string; permalink?: string }[] }>(`${ctx.accountId}/${edge}`, {
          ...tok, fields: 'id,caption,permalink', limit: 10,
        })
        const match = recent.data.find((m) => (m.caption ?? '') === (target.format === 'story' ? '' : target.caption)) ?? recent.data[0]
        if (!match) return restart('Instagram indica que ya se publicó, pero no se encontró la publicación.')
        return { kind: 'done', externalId: match.id, permalink: match.permalink ?? null }
      }

      async function done(mediaId: string): Promise<PublishResult> {
        const r = await graph.get<{ permalink?: string }>(mediaId, { ...tok, fields: 'permalink' })
        return { kind: 'done', externalId: mediaId, permalink: r.permalink ?? null }
      }

      try {
        if (state?.step === 'published') return await done(state.mediaId)
        if (state?.step === 'container') return await advanceContainer(state)
        if (state?.step === 'children') return await advanceChildren(state)
        return await start()
      } catch (err) {
        return { kind: 'error', ...classifyMetaError(err), raw: (err as { raw?: unknown }).raw }
      }
    },
  }
}
