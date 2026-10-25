import { formatDuration, isNineSixteen, MB } from '../media'
import type { Format, Issue, MediaMeta, TargetDraft } from '../types'

export const FACEBOOK_FORMATS = ['post', 'video', 'reel', 'story'] as const satisfies readonly Format[]

/** Requisitos de la API de páginas de Facebook (developers.facebook.com, revisados 2026-10-24). */
export function validateFacebook(t: TargetDraft): Issue[] {
  const issues: Issue[] = []
  const error = (code: string, message: string) => issues.push({ severity: 'error', code, message })
  const warning = (code: string, message: string) => issues.push({ severity: 'warning', code, message })

  if (!(FACEBOOK_FORMATS as readonly string[]).includes(t.format)) {
    error('format', `Facebook no publica el formato "${t.format}".`)
    return issues
  }
  if ([...t.caption].length > 63206) error('caption_length', 'El texto pasa del límite de Facebook (63,206 caracteres).')

  const image = (m: MediaMeta) => {
    if (m.sizeBytes > 10 * MB) error('image_size', 'La imagen pesa más de 10 MB.')
  }
  const duration = (m: MediaMeta, minSec: number, maxSec: number, label: string) => {
    const d = m.durationSec ?? 0
    if (d < minSec || d > maxSec) error('video_duration', `${label} debe durar entre ${formatDuration(minSec)} y ${formatDuration(maxSec)}.`)
  }
  const singleVideo = (label: string) => {
    if (t.media.length !== 1 || t.media[0].kind !== 'video') {
      error('media_count', `${label} lleva exactamente un video.`)
      return null
    }
    return t.media[0]
  }

  switch (t.format) {
    case 'post':
      if (t.media.some((m) => m.kind !== 'image')) error('media_kind', 'Para publicar un video en Facebook usa el formato video o reel.')
      if (t.media.length > 10) error('media_count', 'Una publicación de Facebook lleva máximo 10 imágenes.')
      if (t.media.length === 0 && !t.caption.trim()) error('empty', 'Escribe un texto o agrega al menos una imagen.')
      t.media.filter((m) => m.kind === 'image').forEach(image)
      break
    case 'video':
      singleVideo('Un video de Facebook')
      break
    case 'reel': {
      const m = singleVideo('Un reel')
      if (m) {
        duration(m, 3, 90, 'El reel')
        if (Math.min(m.width, m.height) < 540 || Math.max(m.width, m.height) < 960) {
          error('video_resolution', 'El reel necesita al menos 540×960.')
        }
        if (!isNineSixteen(m)) warning('ratio', 'Facebook pide reels verticales 9:16.')
      }
      break
    }
    case 'story':
      if (t.media.length !== 1) error('media_count', 'Una story lleva exactamente una imagen o un video.')
      else {
        const m = t.media[0]
        if (m.kind === 'image') image(m)
        else duration(m, 3, 60, 'La story')
        if (!isNineSixteen(m)) warning('ratio', 'Facebook recomienda stories verticales 9:16.')
      }
      break
  }
  return issues
}
