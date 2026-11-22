const BASE = 'http://planner.invalid'

/**
 * Ruta interna a la que se puede regresar después del login; null si podría llevar fuera del sitio.
 * Los navegadores ignoran tabuladores y saltos de línea y tratan "\" como "/", así que "/\t/malo.test"
 * terminaría en otro dominio: se rechazan y, además, se comprueba que la URL resuelta siga en el sitio.
 */
export function safeNext(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(value)) return null
  let u: URL
  try {
    u = new URL(value, BASE)
  } catch {
    return null
  }
  if (u.origin !== BASE) return null
  return u.pathname + u.search + u.hash
}
