export interface CaptionCut {
  maxChars: number
  maxLines: number
}

/** Instagram muestra unas 2 líneas o 125 caracteres antes de "más"; Facebook, unas 4 líneas. */
export const IG_CAPTION: CaptionCut = { maxChars: 125, maxLines: 2 }
export const FB_CAPTION: CaptionCut = { maxChars: 240, maxLines: 4 }

export function truncateCaption(text: string, cut: CaptionCut): { text: string; truncated: boolean } {
  const clean = text.trim()
  let shown = clean.split('\n').slice(0, cut.maxLines).join('\n')
  const chars = [...shown]
  if (chars.length > cut.maxChars) shown = chars.slice(0, cut.maxChars).join('').trimEnd()
  return { text: shown, truncated: shown.length < clean.length }
}

/** aspect-ratio CSS de una imagen en el feed: la red la ajusta entre 3:4 y 1.91:1. Sin medidas, 4:5. */
export function feedAspect(width: number, height: number): string {
  if (!width || !height) return '4 / 5'
  const ratio = Math.min(1.91, Math.max(0.75, width / height))
  return `${Math.round(ratio * 1000)} / 1000`
}

/** Archivo tal como lo dibuja la vista previa. */
export interface PreviewMedia {
  id: string
  kind: 'image' | 'video'
  /** Copia local recién subida o miniatura firmada; null mientras no hay ninguna. */
  url: string | null
  /** true si `url` es el video en sí (subida local); si no, es una imagen fija. */
  playable: boolean
  width: number
  height: number
}
