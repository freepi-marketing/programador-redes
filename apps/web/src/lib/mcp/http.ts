/** Lo que necesita el MCP del entorno. Se arma en la ruta con serverEnv(); en pruebas, a mano. */
export interface McpEnv {
  siteUrl: string
  supabaseUrl: string
  anonKey: string
}

const trim = (url: string) => url.replace(/\/+$/, '')

export function bearerToken(header: string | null): string | null {
  const match = header?.match(/^Bearer\s+(\S+)$/i)
  return match ? match[1] : null
}

export function mcpResourceUrl(siteUrl: string): string {
  return `${trim(siteUrl)}/api/mcp`
}

export function resourceMetadataUrl(siteUrl: string): string {
  return `${trim(siteUrl)}/.well-known/oauth-protected-resource/api/mcp`
}

/** Dónde publica Supabase los metadatos de su servidor OAuth (comprobado en local: la forma /auth/v1/.well-known/…; la forma RFC 8414 con la ruta insertada da 404). */
export function authorizationServerMetadataUrl(supabaseUrl: string): string {
  return `${trim(supabaseUrl)}/auth/v1/.well-known/oauth-authorization-server`
}

/** Metadatos del recurso protegido (RFC 9728): le dicen a Claude dónde pedir el token. */
export function protectedResourceMetadata(env: Pick<McpEnv, 'siteUrl' | 'supabaseUrl'>) {
  return {
    resource: mcpResourceUrl(env.siteUrl),
    authorization_servers: [`${trim(env.supabaseUrl)}/auth/v1`],
    bearer_methods_supported: ['header'],
    resource_name: 'Planner',
  }
}

export function unauthorized(siteUrl: string): Response {
  return new Response(JSON.stringify({ error: 'unauthorized', error_description: 'Conecta tu cuenta del Planner.' }), {
    status: 401,
    headers: {
      'content-type': 'application/json',
      'www-authenticate': `Bearer resource_metadata="${resourceMetadataUrl(siteUrl)}"`,
    },
  })
}

/** Sin sesiones no hay flujo SSE que abrir con GET ni sesión que cerrar con DELETE: solo POST. */
export function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ error: 'method_not_allowed' }), {
    status: 405,
    headers: { 'content-type': 'application/json', allow: 'POST' },
  })
}
