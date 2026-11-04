import { classifyMetaError, isAmbiguousMetaError } from '../meta/errors'
import type { GraphClient, GraphParams } from '../meta/graph'
import type { Checkpoint, PublishResult, Publisher } from '../types'
import { INSTAGRAM_FORMATS, readCollaborators, readCover, validateInstagram } from './rules'

type State =
  | { step: 'children'; childIds: string[]; polls: number }
  /** startedAt (ISO): cuándo se creó el contenedor; acota la búsqueda si hay que recuperar la publicación. */
  | { step: 'container'; containerId: string; polls: number; startedAt?: string }
  /** Punto sin retorno: el siguiente paso es media_publish. */
  | { step: 'committing'; containerId: string; startedAt?: string }
  | { step: 'published'; mediaId: string }

export interface InstagramPublisherOptions {
  /** Reloj inyectable para pruebas. */
  now?: () => Date
}

const POLL_SEC = 30
const MAX_POLLS = 30 // 15 minutos procesando
const CONTAINER_TIMEOUT_MS = 120_000
const PUBLISH_TIMEOUT_MS = 120_000
const RECOVERY_WINDOW_MS = 60_000

const NOT_SURE = 'No se pudo confirmar si salió en Instagram; revisa la cuenta antes de reintentar.'

const pending = (state: State, retryInSec: number): PublishResult => ({ kind: 'pending', checkpoint: state as unknown as Checkpoint, retryInSec })
const commit = (state: Extract<State, { step: 'committing' }>): PublishResult => ({
  kind: 'pending', checkpoint: state as unknown as Checkpoint, retryInSec: 0, commit: true,
})
const uncertain = (raw?: unknown): PublishResult => ({ kind: 'error', category: 'uncertain', message: NOT_SURE, ...(raw === undefined ? {} : { raw }) })
const restart = (message: string): PublishResult => ({ kind: 'error', category: 'transient', message, restart: true })
const unprocessable = (detail?: string): PublishResult => ({
  kind: 'error', category: 'content', message: `Instagram no pudo procesar el archivo${detail ? `: ${detail}` : '.'}`,
})

const normalize = (caption: string | undefined) => (caption ?? '').replace(/\r\n/g, '\n').trim()
/** Instagram manda "2026-10-24T12:00:00+0000"; se pasa a "+00:00" para que Date.parse no dependa del motor. */
const parseTime = (ts: string | undefined) => (ts ? Date.parse(ts.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : NaN)

interface RecentMedia {
  id: string
  caption?: string
  permalink?: string
  timestamp?: string
  media_type?: string
}

export function createInstagramPublisher(graph: GraphClient, opts: InstagramPublisherOptions = {}): Publisher {
  const now = opts.now ?? (() => new Date())
  return {
    network: 'instagram',
    formats: INSTAGRAM_FORMATS,
    validate: validateInstagram,

    async publish(target, ctx, checkpoint) {
      const tok = { access_token: ctx.accessToken }
      // fresh lo agrega el motor en memoria justo después de guardar el punto sin retorno; nunca se devuelve.
      const { fresh, ...saved } = checkpoint ?? {}
      const state = checkpoint ? (saved as unknown as State) : null
      const hasVideo = target.media.some((m) => m.kind === 'video')

      // Van en el contenedor (o el padre del carrusel); Instagram manda la invitación y la otra cuenta la acepta.
      const invited = readCollaborators(target.options)
      const collaborators = invited.length ? { collaborators: JSON.stringify(invited) } : {}
      // El worker entrega la imagen de portada ya firmada en coverUrl; sin ella, Instagram elige su portada.
      const cover = readCover(target.options)
      const coverUrl = typeof target.options.coverUrl === 'string' ? target.options.coverUrl : null
      const reelCover = cover?.kind === 'frame' ? { thumb_offset: cover.offsetMs } : cover?.kind === 'image' && coverUrl ? { cover_url: coverUrl } : {}
      const statusOf = (id: string) => graph.get<{ status_code?: string; status?: string }>(id, { ...tok, fields: 'status_code,status' })
      const createContainer = (params: GraphParams) =>
        graph.post<{ id: string }>(`${ctx.accountId}/media`, { ...tok, ...params }, { timeoutMs: CONTAINER_TIMEOUT_MS })
      const container = (containerId: string, retryInSec: number) =>
        pending({ step: 'container', containerId, polls: 0, startedAt: now().toISOString() }, retryInSec)

      async function start(): Promise<PublishResult> {
        if (target.format === 'carousel') return createChild([])
        const m = target.media[0]
        const params =
          target.format === 'post'
            ? { image_url: m.url, caption: target.caption, ...collaborators }
            : target.format === 'reel'
              ? { media_type: 'REELS', video_url: m.url, caption: target.caption, share_to_feed: target.options.shareToFeed !== false, ...collaborators, ...reelCover }
              : { media_type: 'STORIES', ...(m.kind === 'image' ? { image_url: m.url } : { video_url: m.url }) }
        const c = await createContainer(params)
        return container(c.id, m.kind === 'video' ? POLL_SEC : 0)
      }

      /** Un hijo del carrusel por paso: el motor extiende el lease entre hijos y un reinicio no duplica contenedores. */
      async function createChild(childIds: string[]): Promise<PublishResult> {
        const m = target.media[childIds.length]
        const child = await createContainer({
          is_carousel_item: true,
          ...(m.kind === 'image' ? { image_url: m.url } : { media_type: 'VIDEO', video_url: m.url }),
        })
        const next = [...childIds, child.id]
        const allCreated = next.length >= target.media.length
        return pending({ step: 'children', childIds: next, polls: 0 }, allCreated && hasVideo ? POLL_SEC : 0)
      }

      async function advanceChildren(s: Extract<State, { step: 'children' }>): Promise<PublishResult> {
        if (s.childIds.length < target.media.length) return createChild(s.childIds)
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
        const parent = await createContainer({ media_type: 'CAROUSEL', children: s.childIds.join(','), caption: target.caption, ...collaborators })
        return container(parent.id, 0)
      }

      async function advanceContainer(s: Extract<State, { step: 'container' }>): Promise<PublishResult> {
        const r = await statusOf(s.containerId)
        switch (r.status_code) {
          case 'FINISHED':
            // Listo para publicar: antes de media_publish, el punto sin retorno.
            return commit({ step: 'committing', containerId: s.containerId, ...(s.startedAt ? { startedAt: s.startedAt } : {}) })
          case 'PUBLISHED':
            return recoverPublished(s)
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

      const mediaPublish = (containerId: string) =>
        graph.post<{ id?: string }>(`${ctx.accountId}/media_publish`, { ...tok, creation_id: containerId }, { timeoutMs: PUBLISH_TIMEOUT_MS })

      /**
       * Con fresh: se acaba de guardar el punto sin retorno y se publica. Una falla ambigua (o 200 sin id) es temporal sin
       * reiniciar: el motor conserva el checkpoint committing y al reanudar (sin fresh) el estado del contenedor decide.
       * Un rechazo claro de Meta no publicó nada: vuelve al contenedor (notApplied).
       *
       * Sin fresh: el worker se cayó o la llamada fue ambigua. PUBLISHED → se recupera; FINISHED → se repite media_publish
       * con el mismo contenedor (no puede crear una segunda publicación); cualquier otra cosa o falla → revisar.
       */
      async function committing(s: Extract<State, { step: 'committing' }>): Promise<PublishResult> {
        if (fresh === true) {
          let media: { id?: string }
          try {
            media = await mediaPublish(s.containerId)
          } catch (err) {
            const raw = (err as { raw?: unknown }).raw
            const classified = classifyMetaError(err)
            if (isAmbiguousMetaError(err)) return { kind: 'error', ...classified, category: 'transient', restart: false, raw }
            const revertTo = { step: 'container', containerId: s.containerId, polls: 0, ...(s.startedAt ? { startedAt: s.startedAt } : {}) }
            // restart:false: el motor conserva revertTo y el estado del contenedor decide en la siguiente corrida.
            return { kind: 'error', ...classified, restart: false, raw, notApplied: true, revertTo }
          }
          if (!media.id) return { kind: 'error', category: 'transient', message: 'Instagram respondió sin el id de la publicación; se comprobará el estado.' }
          return pending({ step: 'published', mediaId: media.id }, 0)
        }
        const r = await statusOf(s.containerId)
        if (r.status_code === 'PUBLISHED') return recoverPublished(s)
        if (r.status_code !== 'FINISHED') return uncertain()
        try {
          const media = await mediaPublish(s.containerId)
          return media.id ? pending({ step: 'published', mediaId: media.id }, 0) : uncertain()
        } catch (err) {
          // Meta puede rechazar un contenedor ya usado mientras se pone al día: no se sabe si salió.
          return uncertain((err as { raw?: unknown }).raw)
        }
      }

      /**
       * El contenedor ya se publicó pero no alcanzamos a guardar el id (p. ej. el worker se reinició). Se busca entre lo
       * reciente, desde startedAt - 60 s: por texto normalizado, o en stories la más antigua. Sin coincidencia no se
       * adivina: sale como publicada sin id.
       */
      async function recoverPublished(s: { startedAt?: string }): Promise<PublishResult> {
        const isStory = target.format === 'story'
        const recent = await graph.get<{ data?: RecentMedia[] }>(`${ctx.accountId}/${isStory ? 'stories' : 'media'}`, {
          ...tok, fields: 'id,caption,permalink,timestamp,media_type', limit: 25,
        })
        const started = parseTime(s.startedAt)
        const bounded = !Number.isNaN(started)
        const since = started - RECOVERY_WINDOW_MS
        const inWindow = (recent.data ?? [])
          .filter((m) => !bounded || parseTime(m.timestamp) >= since)
          .sort((a, b) => parseTime(a.timestamp) - parseTime(b.timestamp))

        let match: RecentMedia | undefined
        if (isStory) {
          // Las stories no tienen texto: sin startedAt no hay forma segura de elegir.
          match = bounded ? inWindow[0] : undefined
        } else {
          const caption = normalize(target.caption)
          const same = inWindow.filter((m) => normalize(m.caption) === caption)
          // Con ventana, la primera que salió después de crear el contenedor; sin ella (checkpoint anterior), la última.
          match = bounded ? same[0] : (recent.data ?? []).find((m) => normalize(m.caption) === caption)
        }
        return { kind: 'done', externalId: match?.id ?? null, permalink: match?.permalink ?? null }
      }

      async function done(mediaId: string): Promise<PublishResult> {
        let permalink: string | null = null
        try {
          permalink = (await graph.get<{ permalink?: string }>(mediaId, { ...tok, fields: 'permalink' })).permalink ?? null
        } catch {
          // El permalink es opcional: la publicación ya salió.
        }
        return { kind: 'done', externalId: mediaId, permalink }
      }

      try {
        if (state?.step === 'published') return await done(state.mediaId)
        if (state?.step === 'committing') return await committing(state)
        if (state?.step === 'container') return await advanceContainer(state)
        if (state?.step === 'children') return await advanceChildren(state)
        return await start()
      } catch (err) {
        return { kind: 'error', ...classifyMetaError(err), raw: (err as { raw?: unknown }).raw }
      }
    },
  }
}
