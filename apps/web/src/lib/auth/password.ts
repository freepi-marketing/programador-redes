export const MIN_PASSWORD = 10

/** Mensaje de error de la contraseña nueva, o null si está bien. */
export function passwordProblem(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD) return `Usa al menos ${MIN_PASSWORD} caracteres.`
  if (password !== confirm) return 'Las contraseñas no coinciden.'
  return null
}

/** Ruta interna a la que se va después del link de acceso; nunca otro sitio. */
export function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/brands'
  return raw
}
