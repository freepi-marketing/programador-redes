import type { MediaMeta } from './types'

export const MB = 1024 * 1024

export function isNineSixteen(m: MediaMeta): boolean {
  return Math.abs(m.width / m.height - 9 / 16) < 0.01
}

export function formatDuration(sec: number): string {
  return sec >= 60 ? `${sec / 60} min` : `${sec} s`
}
