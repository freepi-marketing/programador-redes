import { classifyMetaError } from '../meta/errors'
import type { GraphClient } from '../meta/graph'
import type { Checkpoint, PublishResult, Publisher } from '../types'
import { FACEBOOK_FORMATS, validateFacebook } from './rules'

type State =
  | { step: 'photos'; photoIds: string[] }
  | { step: 'story-photo'; photoId: string }
  | { step: 'uploading'; videoId: string; uploadUrl: string }
  | { step: 'uploaded'; videoId: string }
  | { step: 'processing'; videoId: string; polls: number }

const POLL_SEC = 30
const MAX_POLLS = 40 // 20 minutos procesando

const pending = (state: State, retryInSec: number): PublishResult => ({ kind: 'pending', checkpoint: state as unknown as Checkpoint, retryInSec })
const restart = (message: string): PublishResult => ({ kind: 'error', category: 'transient', message, restart: true })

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
      const state = checkpoint as unknown as State | null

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

      async function post(): Promise<PublishResult> {
        const images = target.media
        if (images.length === 0) {
          const r = await graph.post<{ id: string }>(`${page}/feed`, { ...tok, message: target.caption })
          return finish(r.id)
        }
        if (images.length === 1) {
          const r = await graph.post<{ id: string; post_id?: string }>(`${page}/photos`, { ...tok, url: images[0].url, caption: target.caption })
          return finish(r.post_id ?? r.id)
        }
        // Varias fotos: se suben sin publicar (una por paso, para reanudar sin duplicar) y se publican juntas.
        const photoIds = state?.step === 'photos' ? state.photoIds : []
        if (photoIds.length < images.length) {
          const r = await graph.post<{ id: string }>(`${page}/photos`, { ...tok, url: images[photoIds.length].url, published: false })
          return pending({ step: 'photos', photoIds: [...photoIds, r.id] }, 0)
        }
        const attached = Object.fromEntries(photoIds.map((id, i) => [`attached_media[${i}]`, JSON.stringify({ media_fbid: id })]))
        const r = await graph.post<{ id: string }>(`${page}/feed`, { ...tok, message: target.caption, ...attached })
        return finish(r.id)
      }

      async function video(): Promise<PublishResult> {
        const r = await graph.post<{ id: string }>(`${page}/videos`, { ...tok, file_url: target.media[0].url, description: target.caption })
        return finish(r.id)
      }

      /** Inicia la sesión y sube el video por URL; null cuando ya está subido. */
      async function upload(edge: 'video_reels' | 'video_stories'): Promise<PublishResult | null> {
        if (!state) {
          const r = await graph.post<{ video_id: string; upload_url: string }>(`${page}/${edge}`, { ...tok, upload_phase: 'start' })
          return pending({ step: 'uploading', videoId: r.video_id, uploadUrl: r.upload_url }, 0)
        }
        if (state.step === 'uploading') {
          await graph.postUrl(state.uploadUrl, { Authorization: `OAuth ${ctx.accessToken}`, file_url: target.media[0].url })
          return pending({ step: 'uploaded', videoId: state.videoId }, 0)
        }
        return null
      }

      async function reel(): Promise<PublishResult> {
        const uploading = await upload('video_reels')
        if (uploading) return uploading
        if (state?.step === 'uploaded') {
          await graph.post(`${page}/video_reels`, {
            ...tok, upload_phase: 'finish', video_id: state.videoId, video_state: 'PUBLISHED', description: target.caption,
          })
          return pending({ step: 'processing', videoId: state.videoId, polls: 0 }, POLL_SEC)
        }
        if (state?.step === 'processing') {
          const s = (await graph.get<VideoStatus>(state.videoId, { ...tok, fields: 'status' })).status ?? {}
          if (s.video_status === 'error' || s.processing_phase?.status === 'error' || s.publishing_phase?.publish_status === 'error') {
            const detail = s.processing_phase?.error?.message
            return { kind: 'error', category: 'content', message: `Facebook no pudo procesar el reel${detail ? `: ${detail}` : '.'}` }
          }
          if (s.publishing_phase?.publish_status === 'published' || s.publishing_phase?.status === 'complete') return finish(state.videoId)
          if (s.video_status === 'expired') return restart('La subida del reel venció en Facebook; se volverá a subir.')
          return state.polls + 1 >= MAX_POLLS
            ? restart('Facebook tardó demasiado en procesar el reel.')
            : pending({ ...state, polls: state.polls + 1 }, POLL_SEC)
        }
        return restart('Estado de publicación desconocido; se volverá a empezar.')
      }

      async function photoStory(): Promise<PublishResult> {
        if (state?.step !== 'story-photo') {
          const r = await graph.post<{ id: string }>(`${page}/photos`, { ...tok, url: target.media[0].url, published: false })
          return pending({ step: 'story-photo', photoId: r.id }, 0)
        }
        const r = await graph.post<{ post_id: string }>(`${page}/photo_stories`, { ...tok, photo_id: state.photoId })
        return { kind: 'done', externalId: r.post_id, permalink: null }
      }

      async function videoStory(): Promise<PublishResult> {
        const uploading = await upload('video_stories')
        if (uploading) return uploading
        if (state?.step !== 'uploaded') return restart('Estado de publicación desconocido; se volverá a empezar.')
        const r = await graph.post<{ post_id: string }>(`${page}/video_stories`, { ...tok, upload_phase: 'finish', video_id: state.videoId })
        return { kind: 'done', externalId: r.post_id, permalink: null }
      }

      try {
        switch (target.format) {
          case 'post':
            return await post()
          case 'video':
            return await video()
          case 'reel':
            return await reel()
          case 'story':
            return target.media[0]?.kind === 'video' ? await videoStory() : await photoStory()
          default:
            return { kind: 'error', category: 'content', message: `Facebook no publica el formato "${target.format}".` }
        }
      } catch (err) {
        return { kind: 'error', ...classifyMetaError(err), raw: (err as { raw?: unknown }).raw }
      }
    },
  }
}
