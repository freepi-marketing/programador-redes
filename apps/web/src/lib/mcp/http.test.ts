import { describe, expect, it } from 'vitest'
import { authorizationServerMetadataUrl, bearerToken, mcpResourceUrl, methodNotAllowed, protectedResourceMetadata, resourceMetadataUrl, unauthorized } from './http'

describe('bearerToken', () => {
  it('lee el token del encabezado Authorization', () => {
    expect(bearerToken('Bearer abc.def')).toBe('abc.def')
    expect(bearerToken('bearer abc')).toBe('abc')
  })
  it('devuelve null sin encabezado o con otro esquema', () => {
    expect(bearerToken(null)).toBeNull()
    expect(bearerToken('Basic abc')).toBeNull()
    expect(bearerToken('Bearer ')).toBeNull()
    expect(bearerToken('Bearer a b')).toBeNull()
  })
})

describe('URLs', () => {
  it('quita la diagonal final del sitio', () => {
    expect(mcpResourceUrl('https://planner.test/')).toBe('https://planner.test/api/mcp')
    expect(resourceMetadataUrl('https://planner.test')).toBe('https://planner.test/.well-known/oauth-protected-resource/api/mcp')
    expect(authorizationServerMetadataUrl('https://x.supabase.co/')).toBe('https://x.supabase.co/auth/v1/.well-known/oauth-authorization-server')
  })
})

describe('protectedResourceMetadata', () => {
  it('apunta al servidor de autorización de Supabase', () => {
    expect(protectedResourceMetadata({ siteUrl: 'https://planner.test', supabaseUrl: 'https://x.supabase.co' })).toEqual({
      resource: 'https://planner.test/api/mcp',
      authorization_servers: ['https://x.supabase.co/auth/v1'],
      bearer_methods_supported: ['header'],
      resource_name: 'Planner',
    })
  })
})

describe('unauthorized', () => {
  it('responde 401 con la URL de los metadatos', async () => {
    const res = unauthorized('https://planner.test')
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toBe('Bearer resource_metadata="https://planner.test/.well-known/oauth-protected-resource/api/mcp"')
    expect(await res.json()).toEqual({ error: 'unauthorized', error_description: 'Conecta tu cuenta del Planner.' })
  })
})

describe('methodNotAllowed', () => {
  it('responde 405 y dice que solo se acepta POST', async () => {
    const res = methodNotAllowed()
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('POST')
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ error: 'method_not_allowed' })
  })
})
