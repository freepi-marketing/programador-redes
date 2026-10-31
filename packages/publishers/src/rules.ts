// Punto de entrada sin dependencias de Node (no importa el cliente Graph): se usa también en el navegador.
import { FACEBOOK_FORMATS, validateFacebook } from './facebook/rules'
import { INSTAGRAM_FORMATS, validateInstagram } from './instagram/rules'
import { TIKTOK_FORMATS, validateTikTok } from './tiktok/rules'
import type { Format, Issue, Network, TargetDraft } from './types'

export type { Format, Issue, MediaMeta, Network, TargetDraft } from './types'
export { FACEBOOK_FORMATS, INSTAGRAM_FORMATS, TIKTOK_FORMATS, validateFacebook, validateInstagram, validateTikTok }
export { DEFAULT_TIKTOK_OPTIONS, TIKTOK_PRIVACY, readTikTokOptions } from './tiktok/rules'
export type { TikTokOptions, TikTokPrivacy } from './tiktok/rules'

/** La documentación oficial revisada no da estos topes: son conservadores y la red tiene la última palabra. */
export const COMMENT_TEXT_LIMIT: Record<Exclude<Network, 'youtube'>, number> = { instagram: 2200, facebook: 8000, tiktok: 150 }

export const FORMATS_BY_NETWORK: Record<Network, readonly Format[]> = {
  instagram: INSTAGRAM_FORMATS,
  facebook: FACEBOOK_FORMATS,
  tiktok: TIKTOK_FORMATS,
  youtube: [],
}

export function validateDraft(network: Network, draft: TargetDraft): Issue[] {
  if (network === 'instagram') return validateInstagram(draft)
  if (network === 'facebook') return validateFacebook(draft)
  if (network === 'tiktok') return validateTikTok(draft)
  return [{ severity: 'error', code: 'network', message: `Todavía no se puede publicar en ${network}.` }]
}
