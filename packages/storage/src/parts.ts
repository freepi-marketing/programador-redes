/** Tamaño de cada parte de la subida multiparte. R2 exige al menos 5 MB por parte, salvo la última. */
export const PART_SIZE = 16 * 1024 * 1024

export function partCount(size: number): number {
  return Math.max(1, Math.ceil(size / PART_SIZE))
}
