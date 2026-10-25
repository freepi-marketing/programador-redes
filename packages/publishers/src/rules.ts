// Punto de entrada sin dependencias de Node (no importa el cliente Graph): se usa también en el navegador.
import { FACEBOOK_FORMATS, validateFacebook } from './facebook/rules'
import { INSTAGRAM_FORMATS, validateInstagram } from './instagram/rules'
import type { Format, Issue, Network, TargetDraft } from './types'

export type { Format, Issue, MediaMeta, Network, TargetDraft } from './types'
export { FACEBOOK_FORMATS, INSTAGRAM_FORMATS, validateFacebook, validateInstagram }

export const FORMATS_BY_NETWORK: Record<Network, readonly Format[]> = {
  instagram: INSTAGRAM_FORMATS,
  facebook: FACEBOOK_FORMATS,
  tiktok: [],
  youtube: [],
}

export function validateDraft(network: Network, draft: TargetDraft): Issue[] {
  if (network === 'instagram') return validateInstagram(draft)
  if (network === 'facebook') return validateFacebook(draft)
  return [{ severity: 'error', code: 'network', message: `Todavía no se puede publicar en ${network}.` }]
}
