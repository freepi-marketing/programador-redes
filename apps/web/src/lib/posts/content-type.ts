import type { Format, Network } from '@programador/publishers/rules'

/** Lo que elige la persona en el editor; cada red lo traduce a su formato. */
export type ContentType = 'imagen' | 'carrusel' | 'story' | 'reel' | 'video'

export const CONTENT_TYPE_LABEL: Record<ContentType, string> = {
  imagen: 'Imagen',
  carrusel: 'Carrusel',
  story: 'Story',
  reel: 'Reel',
  video: 'Video',
}

const ORDER: ContentType[] = ['imagen', 'carrusel', 'story', 'reel', 'video']

const MAP: Record<Network, Partial<Record<ContentType, Format>>> = {
  instagram: { imagen: 'post', carrusel: 'carousel', story: 'story', reel: 'reel' },
  // En Facebook un "post" con varias fotos es el carrusel.
  facebook: { imagen: 'post', carrusel: 'post', story: 'story', reel: 'reel', video: 'video' },
  tiktok: { imagen: 'photo_carousel', carrusel: 'photo_carousel', reel: 'video', video: 'video' },
  youtube: {},
  // LinkedIn: texto solo, una o varias imágenes, o un video.
  linkedin: { imagen: 'post', carrusel: 'post', reel: 'video', video: 'video' },
}

export function canPublish(network: Network): boolean {
  return Object.keys(MAP[network]).length > 0
}

export function formatFor(network: Network, type: ContentType): Format | null {
  return MAP[network][type] ?? null
}

/** Tipos que tienen sentido para al menos una de las redes elegidas. */
export function typesFor(networks: Network[]): ContentType[] {
  return ORDER.filter((t) => networks.some((n) => MAP[n][t]))
}

export function suggestType(media: { kind: 'image' | 'video' }[]): ContentType {
  if (media.length === 1 && media[0].kind === 'video') return 'reel'
  if (media.length > 1) return 'carrusel'
  return 'imagen'
}

/** Tipo de una publicación guardada, a partir de los formatos de sus destinos. */
export function typeFromFormats(formats: Format[], mediaCount: number): ContentType | null {
  // TikTok usa 'video' tanto para Reel como para Video: manda cualquier otro formato que lo aclare.
  switch (formats.find((f) => f !== 'video') ?? formats[0]) {
    case 'carousel': return 'carrusel'
    case 'story': return 'story'
    case 'reel': return 'reel'
    case 'video': return 'video'
    case 'post':
    case 'photo_carousel': return mediaCount > 1 ? 'carrusel' : 'imagen'
    default: return null
  }
}
