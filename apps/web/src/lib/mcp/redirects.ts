/** Regresos de Claude en la web. */
const CLAUDE_CALLBACKS = new Set(['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'])

/** Claude Code y la app de escritorio regresan a un puerto local. */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1'])

/**
 * Solo se autoriza a clientes que regresan a Claude: el registro de clientes de Supabase es abierto,
 * así que cualquiera podría registrar un cliente que regrese a su propio dominio y pedir permiso con nuestra pantalla.
 */
export function isAllowedRedirect(uri: string): boolean {
  if (CLAUDE_CALLBACKS.has(uri)) return true
  let u: URL
  try {
    u = new URL(uri)
  } catch {
    return false
  }
  return u.protocol === 'http:' && LOOPBACK_HOSTS.has(u.hostname) && u.username === '' && u.password === ''
}

/** Dominio al que regresa la autorización, para mostrarlo en la pantalla de permiso. */
export function redirectHost(uri: string): string {
  try {
    return new URL(uri).host || uri
  } catch {
    return uri
  }
}
