import type { Checkpoint, PublishResult, Publisher, TargetInput } from '../types'
import { createLinkedInClient, LinkedInError, type LinkedInClient } from './api'
import { LINKEDIN_FORMATS, linkedInText, validateLinkedIn } from './rules'

type State =
  | { step: 'images'; urns: string[] }
  | { step: 'video'; video: string; uploadToken: string; parts: { uploadUrl: string; firstByte: number; lastByte: number }[]; etags: string[] }
  | { step: 'processing'; video: string; polls: number }
  | { step: 'committing'; media: string[] }

const POLL_SEC = 20
const MAX_POLLS = 45 // 15 minutos procesando: se reintenta desde el principio
const NOT_SURE = 'No se pudo confirmar si salió en LinkedIn; revisa el perfil antes de reintentar.'

const pending = (state: State, retryInSec = 0, commit = false): PublishResult =>
  ({ kind: 'pending', checkpoint: state as unknown as Checkpoint, retryInSec, ...(commit ? { commit: true } : {}) })

async function read(url: string, range?: { first: number; last: number }): Promise<Uint8Array> {
  const res = await fetch(url, range ? { headers: { Range: `bytes=${range.first}-${range.last}` } } : undefined)
  if (!res.ok) throw new Error(`No se pudo leer el archivo (${res.status})`)
  return new Uint8Array(await res.arrayBuffer())
}

/** Antes del punto sin retorno nada se publicó: los errores se reintentan o se piden corregir. */
function beforeCommit(err: unknown): PublishResult {
  if (err instanceof LinkedInError) {
    if (err.status === 401) return { kind: 'error', category: 'account', message: 'LinkedIn rechazó el acceso; hay que reconectar el perfil.' }
    if (err.status === 403) return { kind: 'error', category: 'account', message: 'LinkedIn no dio permiso para publicar en este perfil; reconéctalo.' }
    if (err.status !== null && err.status >= 400 && err.status < 500 && err.status !== 429) {
      return { kind: 'error', category: 'content', message: err.message, raw: err.body }
    }
  }
  return { kind: 'error', category: 'transient', message: (err as Error).message, retryInSec: 60 }
}

function postBody(target: TargetInput, author: string, media: string[]) {
  const content = media.length === 0 ? undefined : media.length === 1 ? { media: { id: media[0] } } : { multiImage: { images: media.map((id) => ({ id })) } }
  return {
    author,
    commentary: linkedInText(target.caption),
    visibility: 'PUBLIC',
    distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
    ...(content ? { content } : {}),
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
  }
}

export function createLinkedInPublisher({ version, makeClient }: { version?: string; makeClient?: (token: string) => LinkedInClient } = {}): Publisher {
  const client = makeClient ?? ((token: string) => createLinkedInClient(token, { version }))
  return {
    network: 'linkedin',
    formats: LINKEDIN_FORMATS,
    validate: validateLinkedIn,

    async publish(target, ctx, checkpoint) {
      const { fresh, ...saved } = checkpoint ?? {}
      const author = `urn:li:person:${ctx.accountId}`
      const li = client(ctx.accessToken)
      const state: State = checkpoint
        ? (saved as unknown as State)
        : target.format === 'video'
          ? { step: 'video', video: '', uploadToken: '', parts: [], etags: [] }
          : { step: 'images', urns: [] }

      if (state.step === 'committing') {
        // Sin `fresh` es un reinicio a la mitad: pudo haber salido y no hay forma de comprobarlo.
        if (fresh !== true) return { kind: 'error', category: 'uncertain', message: NOT_SURE }
        try {
          const urn = await li.createPost(postBody(target, author, state.media))
          return { kind: 'done', externalId: urn, permalink: urn ? `https://www.linkedin.com/feed/update/${urn}/` : null }
        } catch (err) {
          if (err instanceof LinkedInError && err.status !== null && err.status < 500) {
            // LinkedIn respondió que no: no se publicó nada.
            const category = err.status === 401 || err.status === 403 ? 'account' : err.status === 429 ? 'transient' : 'content'
            return { kind: 'error', category, message: err.message, notApplied: true, revertTo: state as unknown as Checkpoint, raw: err.body, ...(category === 'transient' ? { retryInSec: 60 } : {}) }
          }
          return { kind: 'error', category: 'uncertain', message: NOT_SURE }
        }
      }

      try {
        if (state.step === 'images') {
          if (state.urns.length >= target.media.length) return pending({ step: 'committing', media: state.urns }, 0, true)
          const m = target.media[state.urns.length]!
          const { uploadUrl, image } = await li.initImage(author)
          await li.upload(uploadUrl, await read(m.url), true)
          return pending({ step: 'images', urns: [...state.urns, image] })
        }
        if (state.step === 'video') {
          const m = target.media[0]!
          if (!state.video) {
            const up = await li.initVideo(author, m.sizeBytes)
            return pending({ step: 'video', video: up.video, uploadToken: up.uploadToken, parts: up.parts, etags: [] })
          }
          if (state.etags.length < state.parts.length) {
            const part = state.parts[state.etags.length]!
            const etag = await li.upload(part.uploadUrl, await read(m.url, { first: part.firstByte, last: part.lastByte }), false)
            if (!etag) throw new LinkedInError('LinkedIn no confirmó una parte del video', 502)
            return pending({ ...state, etags: [...state.etags, etag] })
          }
          await li.finalizeVideo(state.video, state.uploadToken, state.etags)
          return pending({ step: 'processing', video: state.video, polls: 0 }, POLL_SEC)
        }
        const status = await li.videoStatus(state.video)
        if (status === 'AVAILABLE') return pending({ step: 'committing', media: [state.video] }, 0, true)
        if (status === 'PROCESSING_FAILED') return { kind: 'error', category: 'content', message: 'LinkedIn no pudo procesar el video.' }
        if (state.polls + 1 >= MAX_POLLS) return { kind: 'error', category: 'transient', message: 'LinkedIn tardó demasiado en procesar el video; se volverá a subir.', restart: true }
        return pending({ step: 'processing', video: state.video, polls: state.polls + 1 }, POLL_SEC)
      } catch (err) {
        return beforeCommit(err)
      }
    },
  }
}
