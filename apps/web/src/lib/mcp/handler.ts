import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { authenticate } from './auth'
import { unauthorized, type McpEnv } from './http'
import { buildServer } from './server'

// Pasa a importarse de '@/lib/media/import-url' cuando exista (Tarea 9).
export type ImportResult =
  | { ok: true; assetId: string; name: string; kind: 'image' | 'video'; sizeBytes: number }
  | { ok: false; error: string }

/** Dependencias que dependen del servidor (R2, service role). La ruta las da; las pruebas pueden omitirlas. */
export interface McpDeps {
  importMedia?: (input: { brandId: string; url: string }) => Promise<ImportResult>
}

/**
 * Sin sesión: cada petición trae su token y arma su propio servidor.
 * Así no hay estado en memoria que se pierda entre despliegues ni se mezcle entre personas.
 */
export async function handleMcp(req: Request, env: McpEnv, deps: McpDeps = {}): Promise<Response> {
  const auth = await authenticate(req, env)
  if (!auth) return unauthorized(env.siteUrl)
  const server = buildServer(auth, deps)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  // Con enableJsonResponse la respuesta sale completa; el servidor de esta petición no guarda nada más.
  return transport.handleRequest(req)
}
