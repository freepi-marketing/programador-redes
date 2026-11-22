import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { authenticate } from './auth'
import { unauthorized, type McpEnv } from './http'
import { buildServer } from './server'

/**
 * Sin sesión: cada petición trae su token y arma su propio servidor.
 * Así no hay estado en memoria que se pierda entre despliegues ni se mezcle entre personas.
 */
export async function handleMcp(req: Request, env: McpEnv): Promise<Response> {
  const auth = await authenticate(req, env)
  if (!auth) return unauthorized(env.siteUrl)
  const server = buildServer(auth.db)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  // Con enableJsonResponse la respuesta sale completa; el servidor de esta petición no guarda nada más.
  return transport.handleRequest(req)
}
