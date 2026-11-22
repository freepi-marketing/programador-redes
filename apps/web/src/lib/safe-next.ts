/** Ruta interna a la que se puede regresar después del login; null si podría llevar fuera del sitio. */
export function safeNext(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/')) return null
  if (value.startsWith('//') || value.startsWith('/\\')) return null
  return value
}
