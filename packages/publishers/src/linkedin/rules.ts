import { formatDuration, MB } from '../media'
import type { Format, Issue, TargetDraft } from '../types'

export const LINKEDIN_FORMATS = ['post', 'video'] as const satisfies readonly Format[]
export const LINKEDIN_TEXT_LIMIT = 3000
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/gif']
const MAX_IMAGES = 20

/** Requisitos de la Posts API de LinkedIn para perfiles personales. */
export function validateLinkedIn(t: TargetDraft): Issue[] {
  const issues: Issue[] = []
  const error = (code: string, message: string) => issues.push({ severity: 'error', code, message })
  if (!(LINKEDIN_FORMATS as readonly string[]).includes(t.format)) {
    error('format', `LinkedIn no publica el formato "${t.format}".`)
    return issues
  }
  if ([...t.caption].length > LINKEDIN_TEXT_LIMIT) error('caption_length', 'El texto pasa del límite de LinkedIn (3,000 caracteres).')

  if (t.format === 'post') {
    if (t.media.some((m) => m.kind === 'video')) error('media_kind', 'Para un video en LinkedIn usa el tipo Video o Reel.')
    if (t.media.length > MAX_IMAGES) error('media_count', `LinkedIn permite hasta ${MAX_IMAGES} imágenes por publicación.`)
    if (t.media.length === 0 && !t.caption.trim()) error('empty', 'Una publicación sin archivos necesita texto.')
    for (const m of t.media) if (m.kind === 'image' && !IMAGE_MIMES.includes(m.mime)) error('image_format', 'LinkedIn acepta imágenes JPG, PNG o GIF.')
    return issues
  }

  if (t.media.length !== 1 || t.media[0].kind !== 'video') {
    error('media_count', 'Un video de LinkedIn lleva exactamente un video.')
    return issues
  }
  const m = t.media[0]
  const d = m.durationSec ?? 0
  if (d < 3 || d > 30 * 60) error('video_duration', `El video debe durar entre ${formatDuration(3)} y ${formatDuration(30 * 60)}.`)
  if (m.mime !== 'video/mp4') error('video_mime', 'LinkedIn acepta videos MP4.')
  if (m.sizeBytes > 5 * 1024 * MB) error('video_size', 'El video pesa más de 5 GB.')
  return issues
}

// Caracteres que el "little text format" de LinkedIn interpreta; sin escapar, el texto se corta o se pierde.
const RESERVED = /[\\|{}@[\]()<>*_~]/g

/** Texto listo para `commentary`: escapa lo reservado y convierte #palabra en hashtag. */
export function linkedInText(caption: string): string {
  return caption
    .split(/(#[\p{L}\p{N}_]+)/u)
    .map((part) => {
      const tag = /^#([\p{L}\p{N}_]+)$/u.exec(part)
      if (tag) return `{hashtag|\\#|${tag[1]!.replace(RESERVED, (c) => `\\${c}`)}}`
      return part.replace(RESERVED, (c) => `\\${c}`).replace(/#/g, '\\#')
    })
    .join('')
}
