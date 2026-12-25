// Punto de entrada sin dependencias de Node (no importa el cliente Graph): se usa también en el navegador.
import { FACEBOOK_FORMATS, validateFacebook } from './facebook/rules'
import { INSTAGRAM_FORMATS, validateInstagram } from './instagram/rules'
import { TIKTOK_FORMATS, validateTikTok } from './tiktok/rules'
import { LINKEDIN_FORMATS, validateLinkedIn } from './linkedin/rules'
import type { Format, Issue, Network, TargetDraft } from './types'

export type { Format, Issue, MediaMeta, Network, TargetDraft } from './types'
export { FACEBOOK_FORMATS, INSTAGRAM_FORMATS, LINKEDIN_FORMATS, TIKTOK_FORMATS, validateFacebook, validateInstagram, validateLinkedIn, validateTikTok }
export { LINKEDIN_TEXT_LIMIT } from './linkedin/rules'
export { MAX_COLLABORATORS, STORY_STICKER_LABEL, parseCollaborator, readCollaborators, readCover, readStoryAssist } from './instagram/rules'
export type { ReelCover, StoryAssist, StoryStickerKind } from './instagram/rules'
export { DEFAULT_TIKTOK_OPTIONS, TIKTOK_PRIVACY, readTikTokOptions } from './tiktok/rules'
export type { TikTokOptions, TikTokPrivacy } from './tiktok/rules'

/** La documentación oficial revisada no da estos topes: son conservadores y la red tiene la última palabra. */
export const COMMENT_TEXT_LIMIT: Record<'instagram' | 'facebook' | 'tiktok', number> = { instagram: 2200, facebook: 8000, tiktok: 150 }

export const FORMATS_BY_NETWORK: Record<Network, readonly Format[]> = {
  instagram: INSTAGRAM_FORMATS,
  facebook: FACEBOOK_FORMATS,
  tiktok: TIKTOK_FORMATS,
  youtube: [],
  linkedin: LINKEDIN_FORMATS,
}

export function validateDraft(network: Network, draft: TargetDraft): Issue[] {
  if (network === 'instagram') return validateInstagram(draft)
  if (network === 'facebook') return validateFacebook(draft)
  if (network === 'tiktok') return validateTikTok(draft)
  if (network === 'linkedin') return validateLinkedIn(draft)
  return [{ severity: 'error', code: 'network', message: `Todavía no se puede publicar en ${network}.` }]
}

/** account_status de Meta. Lo que significa, en palabras simples. */
export const AD_ACCOUNT_STATUS: Record<number, { label: string; meaning: string }> = {
  1: { label: 'Activa', meaning: 'Todo en orden.' },
  2: { label: 'Deshabilitada', meaning: 'Meta la deshabilitó y sus anuncios no corren.' },
  3: { label: 'Pago pendiente', meaning: 'Hay un pago sin liquidar; los anuncios pueden detenerse.' },
  7: { label: 'En revisión', meaning: 'Meta la está revisando por riesgo.' },
  8: { label: 'Liquidación pendiente', meaning: 'Meta está esperando liquidar lo que se debe.' },
  9: { label: 'Periodo de gracia', meaning: 'Hay que resolver el pago antes de que termine el periodo.' },
  100: { label: 'Por cerrarse', meaning: 'La cuenta está en proceso de cierre.' },
  101: { label: 'Cerrada', meaning: 'La cuenta está cerrada y sus anuncios no corren.' },
}

export const AD_CAMPAIGN_STATUS: Record<string, string> = {
  ACTIVE: 'Activa',
  PAUSED: 'Pausada',
  DELETED: 'Borrada',
  ARCHIVED: 'Archivada',
  IN_PROCESS: 'En proceso',
  WITH_ISSUES: 'Con problemas',
  NOT_LISTED: 'Ya no aparece en Meta',
}
