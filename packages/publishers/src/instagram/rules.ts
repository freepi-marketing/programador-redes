import { formatDuration, isNineSixteen, MB } from '../media'
import type { Format, Issue, MediaMeta, TargetDraft } from '../types'

export const INSTAGRAM_FORMATS = ['post', 'carousel', 'reel', 'story'] as const satisfies readonly Format[]

const VIDEO_MIMES = ['video/mp4', 'video/quicktime']
const VIDEO_CODECS = ['h264', 'hevc']

export const MAX_COLLABORATORS = 3
const USERNAME = /^[a-z0-9._]{1,30}$/

/** Usuario de Instagram escrito a mano ("@Ana.Luz " → "ana.luz"); null si no es válido. */
export function parseCollaborator(text: string): string | null {
  const name = text.trim().replace(/^@/, '').toLowerCase()
  return USERNAME.test(name) ? name : null
}

/** Colaboradores guardados en post_targets.options.instagram, sin repetidos ni inválidos. */
export function readCollaborators(options: Record<string, unknown>): string[] {
  const raw = (options.instagram as { collaborators?: unknown } | undefined)?.collaborators
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.flatMap((v) => (typeof v === 'string' ? parseCollaborator(v) ?? [] : [])))]
}

/** Portada del reel: un cuadro del video (milisegundos desde el inicio) o una imagen de la biblioteca. */
export type ReelCover = { kind: 'frame'; offsetMs: number } | { kind: 'image'; mediaId: string }

/** Portada guardada en post_targets.options.instagram.cover; null si no hay o no es válida. */
export function readCover(options: Record<string, unknown>): ReelCover | null {
  const raw = (options.instagram as { cover?: Record<string, unknown> } | undefined)?.cover
  if (raw?.kind === 'frame' && typeof raw.offsetMs === 'number' && Number.isFinite(raw.offsetMs) && raw.offsetMs >= 0) {
    return { kind: 'frame', offsetMs: Math.round(raw.offsetMs) }
  }
  if (raw?.kind === 'image' && typeof raw.mediaId === 'string' && raw.mediaId) return { kind: 'image', mediaId: raw.mediaId }
  return null
}

/** Historia asistida por Telegram (para agregar sticker de enlace, encuesta o música desde la app). */
export type StoryStickerKind = 'link' | 'poll' | 'music' | 'other'

export interface StoryAssist {
  enabled: boolean
  sticker: StoryStickerKind
  linkUrl: string
  note: string
}

export const STORY_STICKER_LABEL: Record<StoryStickerKind, string> = {
  link: 'Enlace (Link sticker)',
  poll: 'Encuesta / Pregunta',
  music: 'Música / Audio',
  other: 'Otro sticker / mención',
}

export function readStoryAssist(options: Record<string, unknown>): StoryAssist | null {
  const raw = options.storyAssist as Record<string, unknown> | undefined
  if (!raw || raw.enabled !== true) return null
  const sticker: StoryStickerKind =
    raw.sticker === 'link' || raw.sticker === 'poll' || raw.sticker === 'music' || raw.sticker === 'other'
      ? raw.sticker
      : 'link'
  const linkUrl = typeof raw.linkUrl === 'string' ? raw.linkUrl.trim().slice(0, 2000) : ''
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 500) : ''
  return { enabled: true, sticker, linkUrl, note }
}

const countHashtags = (text: string) => (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length
const countMentions = (text: string) => (text.match(/(?:^|[^\w])@[\w.]+/g) ?? []).length

/** Requisitos de la API de publicación de Instagram (developers.facebook.com, revisados 2026-10-24). */
export function validateInstagram(t: TargetDraft): Issue[] {
  const issues: Issue[] = []
  const error = (code: string, message: string) => issues.push({ severity: 'error', code, message })
  const warning = (code: string, message: string) => issues.push({ severity: 'warning', code, message })

  if (!(INSTAGRAM_FORMATS as readonly string[]).includes(t.format)) {
    error('format', `Instagram no publica el formato "${t.format}".`)
    return issues
  }

  const collaborators = readCollaborators(t.options)
  if (t.format === 'story') {
    const assist = readStoryAssist(t.options)
    if (t.caption.trim()) warning('story_caption', 'Las stories no llevan texto: el caption se ignora.')
    if (collaborators.length) warning('story_collaborators', 'Las stories no llevan colaboradores: se ignoran.')
    if (assist?.linkUrl && !/^https?:\/\//i.test(assist.linkUrl)) {
      error('story_assist_url', 'El enlace para el sticker debe empezar con https:// o http://.')
    }
  } else {
    if (collaborators.length > MAX_COLLABORATORS) error('collaborators', `Instagram permite máximo ${MAX_COLLABORATORS} colaboradores.`)
    if ([...t.caption].length > 2200) error('caption_length', 'El texto pasa de 2,200 caracteres.')
    if (countHashtags(t.caption) > 30) error('hashtags', 'Instagram permite máximo 30 hashtags.')
    if (countMentions(t.caption) > 20) error('mentions', 'Instagram permite máximo 20 menciones.')
  }

  const image = (m: MediaMeta, feed: boolean) => {
    if (m.mime !== 'image/jpeg') error('image_format', 'Instagram solo acepta imágenes JPG.')
    if (m.sizeBytes > 8 * MB) error('image_size', 'La imagen pesa más de 8 MB.')
    const ratio = m.width / m.height
    // 3:4 comprobado contra la API real el 2026-10-26 (la documentación aún dice 4:5).
    if (feed && (ratio < 0.75 - 0.005 || ratio > 1.91 + 0.005)) {
      error('image_ratio', 'En el feed, Instagram acepta imágenes entre 3:4 (vertical) y 1.91:1 (horizontal).')
    }
  }
  const video = (m: MediaMeta, minSec: number, maxSec: number, maxMb: number, label: string) => {
    if (!VIDEO_MIMES.includes(m.mime)) error('video_format', 'Instagram solo acepta video MP4 o MOV.')
    if (m.videoCodec && !VIDEO_CODECS.includes(m.videoCodec)) error('video_codec', 'Instagram necesita video en H.264 o HEVC.')
    const d = m.durationSec ?? 0
    if (d < minSec || d > maxSec) error('video_duration', `${label} debe durar entre ${formatDuration(minSec)} y ${formatDuration(maxSec)}.`)
    if (m.sizeBytes > maxMb * MB) error('video_size', `${label} pesa más de ${maxMb} MB.`)
  }

  switch (t.format) {
    case 'post':
      if (t.media.length !== 1) error('media_count', 'Una publicación de Instagram lleva exactamente una imagen.')
      else if (t.media[0].kind !== 'image') error('media_kind', 'Para publicar un video en Instagram usa el formato reel.')
      else image(t.media[0], true)
      break
    case 'carousel': {
      if (t.media.length < 2 || t.media.length > 10) error('media_count', 'Un carrusel lleva entre 2 y 10 elementos.')
      for (const m of t.media) {
        if (m.kind === 'image') image(m, true)
        else video(m, 3, 60, 100, 'Cada video del carrusel')
      }
      if (new Set(t.media.map((m) => (m.width / m.height).toFixed(2))).size > 1) {
        warning('carousel_ratio', 'Instagram recorta todo el carrusel a la proporción del primer elemento.')
      }
      break
    }
    case 'reel':
      if (t.media.length !== 1 || t.media[0].kind !== 'video') error('media_count', 'Un reel lleva exactamente un video.')
      else {
        video(t.media[0], 3, 900, 300, 'El reel')
        if (!isNineSixteen(t.media[0])) warning('ratio', 'Instagram recomienda reels verticales 9:16.')
        const cover = readCover(t.options)
        const durationMs = (t.media[0].durationSec ?? 0) * 1000
        if (cover?.kind === 'frame' && durationMs > 0 && cover.offsetMs > durationMs) error('cover_offset', 'El cuadro de la portada pasa del final del video.')
      }
      break
    case 'story':
      if (t.media.length !== 1) error('media_count', 'Una story lleva exactamente una imagen o un video.')
      else {
        const m = t.media[0]
        if (m.kind === 'image') image(m, false)
        else video(m, 3, 60, 100, 'La story')
        if (!isNineSixteen(m)) warning('ratio', 'Instagram recomienda stories verticales 9:16.')
      }
      break
  }
  return issues
}
