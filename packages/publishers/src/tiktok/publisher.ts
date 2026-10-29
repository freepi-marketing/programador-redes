import { randomUUID } from 'node:crypto'
import { createZernioClient, ZernioError, type ZernioClient, type ZernioPost } from '../zernio/client'
import type { Checkpoint, PublishResult, Publisher, TargetInput } from '../types'
import { readTikTokOptions, TIKTOK_FORMATS, validateTikTok } from './rules'

type Resolving = { step: 'resolving'; postId: string; externalId: string | null; polls: number; linkPolls?: number }
type State = { step: 'committing'; key: string } | Resolving

const POLL_SEC = 60
const CONFLICT_SEC = 30
const LINK_POLLS = 20 // ya publicado: se espera el link hasta 20 consultas desde que salió
const MAX_POLLS = 40 // sin terminar después de 40 minutos: lo revisa una persona
const NOT_SURE = 'No se pudo confirmar si salió en TikTok; revisa la cuenta antes de reintentar.'

const pending = (state: State, retryInSec: number): PublishResult => ({ kind: 'pending', checkpoint: state as unknown as Checkpoint, retryInSec })

const cleanLine = (line: string) => line.replace(/https?:\/\/\S+/g, '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim()

/** TikTok usa `content` como título de las fotos: la primera línea con texto, sin hashtags ni links, 90 caracteres. */
function photoTitle(caption: string): string {
  const title = caption.split('\n').map(cleanLine).find((l) => l !== '') ?? 'Fotos'
  return [...title].slice(0, 90).join('')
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

function failureCategory(errorCategory: string | null | undefined): 'account' | 'content' | 'transient' {
  if (errorCategory === 'auth_expired' || errorCategory === 'account_issue') return 'account'
  if (errorCategory === 'user_content' || errorCategory === 'platform_rejected') return 'content'
  return 'transient'
}

/** Lee el resultado de TikTok dentro de la publicación de Zernio; `prev` es null justo después de crearla. */
function outcome(post: ZernioPost, prev: Resolving | null): PublishResult {
  const e = post.platforms.find((p) => p.platform === 'tiktok')
  const status = e?.status ?? post.status
  const externalId = e?.platformPostId ?? null
  const polls = (prev?.polls ?? -1) + 1

  if (post.status === 'cancelled' || status === 'cancelled') {
    // Al crear, Zernio cancela si la cuenta se desconectó: no salió nada. Más tarde ya no hay certeza.
    if (!prev) return { kind: 'error', category: 'account', message: 'Zernio canceló la publicación; revisa la conexión de la cuenta.', notApplied: true, revertTo: null }
    return { kind: 'error', category: 'uncertain', message: NOT_SURE }
  }
  if (status === 'published') {
    if (e?.platformPostUrl) return { kind: 'done', externalId, permalink: e.platformPostUrl }
    const linkPolls = prev?.linkPolls === undefined ? 0 : prev.linkPolls + 1
    if (linkPolls >= LINK_POLLS) return { kind: 'done', externalId, permalink: null }
    return pending({ step: 'resolving', postId: post._id, externalId, polls, linkPolls }, POLL_SEC)
  }
  if (status === 'failed' && (post.status === 'failed' || post.status === 'partial')) {
    // Falla definitiva: con la misma llave Zernio repetiría la falla, así que se deshace el compromiso y el reintento usa otra.
    return {
      kind: 'error',
      category: failureCategory(e?.errorCategory),
      message: `TikTok rechazó la publicación: ${e?.error ?? e?.errorMessage ?? 'sin detalle'}`,
      notApplied: true,
      revertTo: null,
    }
  }
  if (polls >= MAX_POLLS) return { kind: 'error', category: 'uncertain', message: NOT_SURE }
  return pending({ step: 'resolving', postId: post._id, externalId, polls }, POLL_SEC)
}

function requestError(err: unknown, fresh: boolean): PublishResult {
  if (err instanceof ZernioError) {
    if (err.status === 401 || err.status === 403) {
      return { kind: 'error', category: 'account', message: 'Zernio rechazó la llave de API; revísala en el servidor.', notApplied: true, revertTo: null }
    }
    if (err.status === 409 && err.code === 'idempotency_conflict') {
      // La primera solicitud con esta llave sigue en curso: se espera y se repite con la misma llave.
      return { kind: 'error', category: 'transient', message: 'Zernio sigue procesando la publicación.', retryInSec: err.retryAfterSec ?? CONFLICT_SEC }
    }
    // Un 409 en un reintento puede venir de nuestra propia primera solicitud: no se sabe si salió.
    if (err.status === 409 && !fresh) return { kind: 'error', category: 'uncertain', message: NOT_SURE, raw: err.body }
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
      const { fresh, ...saved } = checkpoint ?? {}
      const state = checkpoint ? (saved as unknown as State) : null
      if (!state) return { kind: 'pending', checkpoint: { step: 'committing', key: randomUUID() }, retryInSec: 0, commit: true }

      const zernio = makeClient(ctx.accessToken)
      if (state.step === 'committing') {
        try {
          const { post } = await zernio.createPost(body(target, ctx.accountId), state.key)
          return outcome(post, null)
        } catch (err) {
          return requestError(err, fresh === true)
        }
      }
      try {
        return outcome(await zernio.getPost(state.postId), state)
      } catch (err) {
        if (err instanceof ZernioError && err.status === 404) return { kind: 'error', category: 'uncertain', message: NOT_SURE }
        return { kind: 'error', category: 'transient', message: `No se pudo consultar Zernio: ${(err as Error).message}`, retryInSec: POLL_SEC }
      }
    },
  }
}
