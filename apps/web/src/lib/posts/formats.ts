import { FORMATS_BY_NETWORK, type Format, type Network } from '@programador/publishers/rules'

export const NETWORK_LABEL: Record<Network, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn' }

export const FORMAT_LABEL: Record<Format, string> = {
  post: 'Publicación',
  carousel: 'Carrusel',
  reel: 'Reel',
  story: 'Story',
  video: 'Video',
  short: 'Short',
  photo_carousel: 'Carrusel de fotos',
}

export function formatsFor(network: Network): readonly Format[] {
  return FORMATS_BY_NETWORK[network]
}

export function suggestFormat(network: Network, media: { kind: 'image' | 'video' }[]): Format {
  const allowed = formatsFor(network)
  const pick = (f: Format) => (allowed.includes(f) ? f : allowed[0] ?? 'post')
  if (media.length === 1 && media[0].kind === 'video') return pick('reel')
  if (media.length > 1) return network === 'instagram' ? pick('carousel') : pick('post')
  return pick('post')
}
