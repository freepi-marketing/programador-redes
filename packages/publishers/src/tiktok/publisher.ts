import { randomUUID } from 'node:crypto'
import { createZernioClient, ZernioError, type ZernioClient, type ZernioPost } from '../zernio/client'
import type { Checkpoint, PublishResult, Publisher, TargetInput } from '../types'
import { readTikTokOptions, TIKTOK_FORMATS, validateTikTok } from './rules'

type State =
  | { step: 'committing'; key: string }
  | { step: 'resolving'; postId: string; externalId: string | null; polls: number }

const POLL_SEC = 60
const LINK_POLLS = 20 // ya publicado: se espera el link hasta 20 minutos
const MAX_POLLS = 40 // sin terminar después de 40 minutos: lo revisa una persona
const NOT_SURE = 'No se pudo confirmar si salió en TikTok; revisa la cuenta antes de reintentar.'

const pending = (state: State, retryInSec: number): PublishResult => ({ kind: 'pending', checkpoint: state as unknown as Checkpoint, retryInSec })

/** TikTok usa `content` como título de las fotos: primera línea, sin hashtags ni links, 90 caracteres. */
function photoTitle(caption: string): string {
  const first = caption.split('\n')[0] ?? ''
  return [...first.replace(/https?:\/\/\S+/g, '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim()].slice(0, 90).join('')
}

function body(target: TargetInput, accountId: string) {
  const o = readTikTokOptions(target.options)
  const photos = target.format === 'photo_carousel'
  return {
    content: photos ? photoTitle(target.caption) : target.caption,
    mediaItems: target.media.map((m) => ({ type: m.kind, url: m.url })),
    platforms: [{ platform: 'tiktok', accountId }],
    tiktokSettings: {
      privacy_level: o.privacy,
      allow_comment: o.allowComment,
      ...(photos
        ? { media_type: 'photo', photo_cover_index: 0, description: target.caption, auto_add_music: true }
        : { allow_duet: o.allowDuet, allow_stitch: o.allowStitch }),
      content_preview_confirmed: true,
      express_consent_given: true,
    },
    publishNow: true,
  }
}

/** Lee el resultado de TikTok dentro de la publicación de Zernio. */
function outcome(post: ZernioPost, polls: number): PublishResult {
  const e = post.platforms.find((p) => p.platform === 'tiktok')
  const status = e?.status ?? post.status
  const externalId = e?.platformPostId ?? null
  if (status === 'published') {
    if (e?.platformPostUrl) return { kind: 'done', externalId, permalink: e.platformPostUrl }
    if (polls + 1 >= LINK_POLLS) return { kind: 'done', externalId, permalink: null }
    return pending({ step: 'resolving', postId: post._id, externalId, polls: polls + 1 }, POLL_SEC)
  }
  if (status === 'failed' || status === 'cancelled') {
    const reason = e?.error ?? e?.errorMessage ?? 'sin detalle'
    // Zernio confirma que no salió: se deshace el compromiso para que el reintento use una llave nueva.
    return {
      kind: 'error',
      category: e?.errorCategory === 'auth_expired' ? 'account' : e?.errorCategory === 'user_content' ? 'content' : 'transient',
      message: `TikTok rechazó la publicación: ${reason}`,
      notApplied: true,
      revertTo: null,
    }
  }
  if (polls + 1 >= MAX_POLLS) return { kind: 'error', category: 'uncertain', message: NOT_SURE }
  return pending({ step: 'resolving', postId: post._id, externalId, polls: polls + 1 }, POLL_SEC)
}

function requestError(err: unknown): PublishResult {
  if (err instanceof ZernioError) {
    if (err.status === 401 || err.status === 403) {
      return { kind: 'error', category: 'account', message: 'Zernio rechazó la llave de API; revísala en el servidor.', notApplied: true, revertTo: null }
    }
    if (err.status === 400 || err.status === 409 || err.status === 422) {
      return { kind: 'error', category: 'content', message: `Zernio rechazó la publicación: ${err.message}`, notApplied: true, revertTo: null, raw: err.body }
    }
  }
  // 429, 5xx o red: el reintento usa la misma llave de idempotencia y no duplica.
  return { kind: 'error', category: 'transient', message: `No se pudo hablar con Zernio: ${(err as Error).message}`, retryInSec: POLL_SEC }
}

export function createTikTokPublisher(makeClient: (apiKey: string) => ZernioClient = createZernioClient): Publisher {
  return {
    network: 'tiktok',
    formats: TIKTOK_FORMATS,
    validate: validateTikTok,

    async publish(target, ctx, checkpoint) {
      const { fresh: _fresh, ...saved } = checkpoint ?? {}
      const state = checkpoint ? (saved as unknown as State) : null
      if (!state) return { kind: 'pending', checkpoint: { step: 'committing', key: randomUUID() }, retryInSec: 0, commit: true }

      const zernio = makeClient(ctx.accessToken)
      if (state.step === 'committing') {
        try {
          const { post } = await zernio.createPost(body(target, ctx.accountId), state.key)
          return outcome(post, -1)
        } catch (err) {
          return requestError(err)
        }
      }
      try {
        return outcome(await zernio.getPost(state.postId), state.polls)
      } catch (err) {
        if (err instanceof ZernioError && err.status === 404) return { kind: 'error', category: 'uncertain', message: NOT_SURE }
        return { kind: 'error', category: 'transient', message: `No se pudo consultar Zernio: ${(err as Error).message}`, retryInSec: POLL_SEC }
      }
    },
  }
}
