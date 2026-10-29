import { formatDuration, isNineSixteen, MB } from '../media'
import type { Format, Issue, TargetDraft } from '../types'

export const TIKTOK_FORMATS = ['video', 'photo_carousel'] as const satisfies readonly Format[]

export const TIKTOK_PRIVACY = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'] as const
export type TikTokPrivacy = (typeof TIKTOK_PRIVACY)[number]

/** Opciones que TikTok exige poder elegir; se guardan en post_targets.options.tiktok. */
export interface TikTokOptions {
  privacy: TikTokPrivacy
  allowComment: boolean
  allowDuet: boolean
  allowStitch: boolean
}

export const DEFAULT_TIKTOK_OPTIONS: TikTokOptions = { privacy: 'PUBLIC_TO_EVERYONE', allowComment: true, allowDuet: true, allowStitch: true }

export function readTikTokOptions(options: Record<string, unknown>): TikTokOptions {
  const raw = (options.tiktok ?? {}) as Record<string, unknown>
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
  return {
    privacy: (TIKTOK_PRIVACY as readonly unknown[]).includes(raw.privacy) ? (raw.privacy as TikTokPrivacy) : DEFAULT_TIKTOK_OPTIONS.privacy,
    allowComment: bool(raw.allowComment, true),
    allowDuet: bool(raw.allowDuet, true),
    allowStitch: bool(raw.allowStitch, true),
  }
}

const VIDEO_MIMES = ['video/mp4', 'video/quicktime', 'video/webm']
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp']

/** Requisitos de TikTok según la documentación de Zernio (revisada 2026-10-29). */
export function validateTikTok(t: TargetDraft): Issue[] {
  const issues: Issue[] = []
  const error = (code: string, message: string) => issues.push({ severity: 'error', code, message })
  const warning = (code: string, message: string) => issues.push({ severity: 'warning', code, message })

  if (!(TIKTOK_FORMATS as readonly string[]).includes(t.format)) {
    error('format', `TikTok no publica el formato "${t.format}".`)
    return issues
  }
  const length = [...t.caption].length

  if (t.format === 'video') {
    if (length > 2200) error('caption_length', 'El texto pasa del límite de TikTok (2,200 caracteres).')
    if (t.media.length !== 1 || t.media[0].kind !== 'video') {
      error('media_count', 'Un video de TikTok lleva exactamente un video.')
      return issues
    }
    const m = t.media[0]
    const d = m.durationSec ?? 0
    if (d < 3 || d > 600) error('video_duration', `El video debe durar entre ${formatDuration(3)} y ${formatDuration(600)}.`)
    if (!VIDEO_MIMES.includes(m.mime)) error('video_mime', 'TikTok acepta videos MP4, MOV o WebM.')
    if (m.sizeBytes > 4096 * MB) error('video_size', 'El video pesa más de 4 GB.')
    if (!isNineSixteen(m)) warning('ratio', 'TikTok se ve mejor con video vertical 9:16.')
    return issues
  }

  if (length > 4000) error('caption_length', 'El texto pasa del límite de TikTok para fotos (4,000 caracteres).')
  if (t.media.length < 1 || t.media.length > 35) error('media_count', 'Las fotos de TikTok llevan de 1 a 35 imágenes.')
  if (t.media.some((m) => m.kind !== 'image')) error('media_kind', 'En TikTok no se mezclan fotos y videos; para video usa el tipo Video.')
  const images = t.media.filter((m) => m.kind === 'image')
  if (images.some((m) => !IMAGE_MIMES.includes(m.mime))) error('image_mime', 'TikTok acepta imágenes JPG, PNG o WebP.')
  if (images.some((m) => m.sizeBytes > 20 * MB)) error('image_size', 'Alguna imagen pesa más de 20 MB.')
  if (images.some((m) => !isNineSixteen(m))) warning('ratio', 'TikTok recomienda fotos verticales 9:16.')
  return issues
}
