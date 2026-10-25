import { classifyMetaError, isAmbiguousMetaError } from '../meta/errors'
import type { GraphClient } from '../meta/graph'
import type { Checkpoint, PublishResult, Publisher } from '../types'
import { FACEBOOK_FORMATS, validateFacebook } from './rules'

/** Llamadas que publican de forma irreversible; cada una va precedida del punto sin retorno. */
type Action =
  | { action: 'feed-text' | 'photo' | 'video' }
  | { action: 'feed-photos'; photoIds: string[] }
  | { action: 'photo-story'; photoId: string }
  | { action: 'video-story-finish' | 'reel-finish'; videoId: string }
type Committing = { step: 'committing' } & Action
/** Antes del punto sin retorno, con todo listo: Meta rechazó la llamada sin publicar y se vuelve a intentar. */
type Ready = { step: 'ready' } & Action

type State =
  | { step: 'photos'; photoIds: string[] }
  | { step: 'uploading'; videoId: string; uploadUrl: string }
  | Committing
  | Ready
  | { step: 'processing'; videoId: string; polls: number }
  // Formato anterior (antes del punto sin retorno). 'story-photo' (y 'photos' completo) pudieron quedar a medio
  // publicar: van a revisión. 'uploaded' solo había subido el video: pasa a committing sin llamar a Meta.
  | { step: 'story-photo'; photoId: string }
  | { step: 'uploaded'; videoId: string }

const POLL_SEC = 30
const MAX_POLLS = 40 // 20 minutos procesando
const UPLOAD_TIMEOUT_MS = 300_000 // Meta descarga el archivo antes de responder

const NOT_SURE = 'No se pudo confirmar si salió en Facebook; revisa la página antes de reintentar.'

const pending = (state: State, retryInSec: number): PublishResult => ({ kind: 'pending', checkpoint: state as unknown as Checkpoint, retryInSec })
const commit = (state: Committing): PublishResult => ({ kind: 'pending', checkpoint: state as unknown as Checkpoint, retryInSec: 0, commit: true })
const uncertain = (message = NOT_SURE, raw?: unknown): PublishResult => ({
  kind: 'error', category: 'uncertain', message, ...(raw === undefined ? {} : { raw }),
})

/** La respuesta 200 no trajo el id de lo publicado: pudo salir sin que lo sepamos. */
class MissingIdError extends Error {}

interface VideoStatus {
  status?: {
    video_status?: string
    processing_phase?: { status?: string; error?: { message?: string } }
    publishing_phase?: { status?: string; publish_status?: string }
  }
}

export function createFacebookPublisher(graph: GraphClient): Publisher {
  return {
    network: 'facebook',
    formats: FACEBOOK_FORMATS,
    validate: validateFacebook,

    async publish(target, ctx, checkpoint) {
      const tok = { access_token: ctx.accessToken }
      const page = ctx.accountId
      // fresh lo agrega el motor en memoria justo después de guardar el punto sin retorno; nunca se devuelve.
      const { fresh, ...saved } = checkpoint ?? {}
      const state = checkpoint ? (saved as unknown as State) : null
      const label = target.format === 'reel' ? 'el reel' : 'el video'

      async function finish(id: string): Promise<PublishResult> {
        let permalink: string | null = null
        try {
          const r = await graph.get<{ permalink_url?: string }>(id, { ...tok, fields: 'permalink_url' })
          if (r.permalink_url) permalink = new URL(r.permalink_url, 'https://www.facebook.com').toString()
        } catch {
          // El permalink es opcional: la publicación ya salió.
        }
        return { kind: 'done', externalId: id, permalink }
      }

      const required = (id: string | undefined): string => {
        if (!id) throw new MissingIdError('Meta respondió sin el id de la publicación.')
        return id
      }

      /** La llamada irreversible del punto sin retorno. Solo se ejecuta con fresh. */
      async function irreversible(s: Committing): Promise<PublishResult> {
        switch (s.action) {
          case 'feed-text': {
            const r = await graph.post<{ id?: string }>(`${page}/feed`, { ...tok, message: target.caption })
            return finish(required(r.id))
          }
          case 'photo': {
            const r = await graph.post<{ id?: string; post_id?: string }>(
              `${page}/photos`, { ...tok, url: target.media[0].url, caption: target.caption }, { timeoutMs: UPLOAD_TIMEOUT_MS },
            )
            return finish(required(r.post_id ?? r.id))
          }
          case 'feed-photos': {
            const attached = Object.fromEntries(s.photoIds.map((id, i) => [`attached_media[${i}]`, JSON.stringify({ media_fbid: id })]))
            const r = await graph.post<{ id?: string }>(`${page}/feed`, { ...tok, message: target.caption, ...attached })
            return finish(required(r.id))
          }
          case 'video': {
            const r = await graph.post<{ id?: string }>(
              `${page}/videos`, { ...tok, file_url: target.media[0].url, description: target.caption }, { timeoutMs: UPLOAD_TIMEOUT_MS },
            )
            return pending({ step: 'processing', videoId: required(r.id), polls: 0 }, POLL_SEC)
          }
          case 'photo-story': {
            const r = await graph.post<{ post_id?: string }>(`${page}/photo_stories`, { ...tok, photo_id: s.photoId })
            return { kind: 'done', externalId: required(r.post_id), permalink: null }
          }
          case 'video-story-finish': {
            const r = await graph.post<{ post_id?: string }>(`${page}/video_stories`, { ...tok, upload_phase: 'finish', video_id: s.videoId })
            return { kind: 'done', externalId: required(r.post_id), permalink: null }
          }
          case 'reel-finish':
            // Responde solo { success }: el id es el del video y el sondeo de status dice si salió.
            await graph.post(`${page}/video_reels`, {
              ...tok, upload_phase: 'finish', video_id: s.videoId, video_state: 'PUBLISHED', description: target.caption,
            })
            return pending({ step: 'processing', videoId: s.videoId, polls: 0 }, POLL_SEC)
          default:
            return uncertain()
        }
      }

      async function committing(s: Committing): Promise<PublishResult> {
        // Sin fresh: el worker se cayó en el punto sin retorno y no sabemos si salió. No se vuelve a publicar.
        if (fresh !== true) return uncertain()
        try {
          return await irreversible(s)
        } catch (err) {
          const raw = (err as { raw?: unknown }).raw
          if (err instanceof MissingIdError || isAmbiguousMetaError(err)) return uncertain(NOT_SURE, raw)
          // Rechazo claro de Meta: no se publicó nada. Se vuelve a "ready" para intentarlo de nuevo con el punto sin retorno.
          const revertTo = { ...s, step: 'ready' } as unknown as Checkpoint
          return { kind: 'error', ...classifyMetaError(err), raw, notApplied: true, revertTo }
        }
      }

      /** Ya se pidió publicar el video: desde aquí nunca se vuelve a subir. */
      async function processing(s: Extract<State, { step: 'processing' }>): Promise<PublishResult> {
        const st = (await graph.get<VideoStatus>(s.videoId, { ...tok, fields: 'status' })).status ?? {}
        if (st.video_status === 'error' || st.processing_phase?.status === 'error' || st.publishing_phase?.publish_status === 'error') {
          const detail = st.processing_phase?.error?.message
          return { kind: 'error', category: 'content', message: `Facebook no pudo procesar ${label}${detail ? `: ${detail}` : '.'}` }
        }
        if (st.publishing_phase?.publish_status === 'published' || st.publishing_phase?.status === 'complete') return finish(s.videoId)
        if (st.video_status === 'expired') {
          return uncertain(`Facebook marcó ${label} como vencido después de pedir publicarlo; revisa la página antes de reintentar.`)
        }
        return s.polls + 1 >= MAX_POLLS
          ? uncertain(`Facebook tardó demasiado en procesar ${label}; revisa la página antes de reintentar.`)
          : pending({ ...s, polls: s.polls + 1 }, POLL_SEC)
      }

      async function post(): Promise<PublishResult> {
        const images = target.media
        if (state && state.step !== 'photos') return uncertain()
        if (images.length === 0) return commit({ step: 'committing', action: 'feed-text' })
        if (images.length === 1) return commit({ step: 'committing', action: 'photo' })
        // Varias fotos: se suben sin publicar (una por paso, para reanudar sin duplicar) y se publican juntas.
        const photoIds = state?.step === 'photos' ? state.photoIds : []
        // Solo el formato anterior guardaba 'photos' completo, justo antes de publicar: pudo haber salido.
        if (photoIds.length >= images.length) return uncertain()
        const r = await graph.post<{ id: string }>(
          `${page}/photos`, { ...tok, url: images[photoIds.length].url, published: false }, { timeoutMs: UPLOAD_TIMEOUT_MS },
        )
        const next = [...photoIds, r.id]
        return next.length < images.length
          ? pending({ step: 'photos', photoIds: next }, 0)
          : commit({ step: 'committing', action: 'feed-photos', photoIds: next })
      }

      /** Inicia la sesión y sube el video por URL; al terminar, el punto sin retorno del finish. */
      async function upload(edge: 'video_reels' | 'video_stories', action: 'reel-finish' | 'video-story-finish'): Promise<PublishResult> {
        if (state?.step === 'uploading') {
          await graph.postUrl(state.uploadUrl, { Authorization: `OAuth ${ctx.accessToken}`, file_url: target.media[0].url }, { timeoutMs: UPLOAD_TIMEOUT_MS })
          return commit({ step: 'committing', action, videoId: state.videoId })
        }
        if (state?.step === 'uploaded') return commit({ step: 'committing', action, videoId: state.videoId })
        if (state) return uncertain()
        const r = await graph.post<{ video_id: string; upload_url: string }>(`${page}/${edge}`, { ...tok, upload_phase: 'start' })
        return pending({ step: 'uploading', videoId: r.video_id, uploadUrl: r.upload_url }, 0)
      }

      async function photoStory(): Promise<PublishResult> {
        if (state) return uncertain()
        const r = await graph.post<{ id: string }>(`${page}/photos`, { ...tok, url: target.media[0].url, published: false }, { timeoutMs: UPLOAD_TIMEOUT_MS })
        return commit({ step: 'committing', action: 'photo-story', photoId: r.id })
      }

      async function start(): Promise<PublishResult> {
        switch (target.format) {
          case 'post':
            return post()
          case 'video':
            return state ? uncertain() : commit({ step: 'committing', action: 'video' })
          case 'reel':
            return upload('video_reels', 'reel-finish')
          case 'story':
            return target.media[0]?.kind === 'video' ? upload('video_stories', 'video-story-finish') : photoStory()
          default:
            return { kind: 'error', category: 'content', message: `Facebook no publica el formato "${target.format}".` }
        }
      }

      try {
        if (state?.step === 'ready') return commit({ ...state, step: 'committing' } as Committing)
        if (state?.step === 'committing') return await committing(state)
        if (state?.step === 'processing') return await processing(state)
        return await start()
      } catch (err) {
        const classified = classifyMetaError(err)
        // Tras pedir publicar el video, una falla al consultar el estado nunca reinicia la subida.
        if (state?.step === 'processing') delete classified.restart
        return { kind: 'error', ...classified, raw: (err as { raw?: unknown }).raw }
      }
    },
  }
}
