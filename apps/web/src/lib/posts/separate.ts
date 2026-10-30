import type { ContentType } from './content-type'

/** Tipo de cada archivo al publicarlos por separado: la story se respeta; lo demás, imagen o video según el archivo. */
export function separateType(kind: 'image' | 'video', type: ContentType): ContentType {
  if (type === 'story') return 'story'
  if (kind === 'image') return 'imagen'
  return type === 'video' ? 'video' : 'reel'
}

/** Horas locales ('YYYY-MM-DDTHH:mm') repartidas desde `start`; sin fecha, todas quedan sin fecha. */
export function separateTimes(start: string, count: number, gapHours: number): string[] {
  if (!start) return Array.from({ length: count }, () => '')
  const base = Date.parse(`${start.slice(0, 16)}:00Z`)
  return Array.from({ length: count }, (_, i) => new Date(base + i * gapHours * 3_600_000).toISOString().slice(0, 16))
}
