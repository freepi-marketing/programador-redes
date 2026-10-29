import type { Tone } from '@/lib/ui/tone'

const GB = 1024 ** 3
/** R2 regala 10 GB al mes; después cobra ~0.015 USD por GB al mes. */
export const FREE_BYTES = 10 * GB
export const WARN_BYTES = 8 * GB
const USD_PER_GB_MONTH = 0.015

export interface UsageLevel {
  tone: Tone
  /** Porcentaje del espacio gratis, tope 100 para la barra. */
  percent: number
  note: string
}

export function usageLevel(bytes: number): UsageLevel {
  const percent = Math.min(100, Math.round((bytes / FREE_BYTES) * 100))
  if (bytes > FREE_BYTES) {
    const cost = ((bytes - FREE_BYTES) / GB) * USD_PER_GB_MONTH
    return { tone: 'danger', percent, note: `Pasaste el espacio gratis: unos ${cost.toFixed(2)} USD al mes.` }
  }
  if (bytes >= WARN_BYTES) return { tone: 'active', percent, note: 'Te acercas al límite gratis.' }
  return { tone: 'success', percent, note: 'Dentro del espacio gratis. Lo publicado hace 30 días se archiva solo.' }
}
