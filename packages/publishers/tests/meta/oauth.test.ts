import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient } from '../../src/meta/graph'
import { buildMetaAuthorizeUrl, exchangeCodeForLongLivedToken, META_SCOPES } from '../../src/meta/oauth'
import { server, useMsw } from '../msw'

useMsw()

describe('buildMetaAuthorizeUrl', () => {
  it('arma la URL del diálogo con scopes y state', () => {
    const url = new URL(buildMetaAuthorizeUrl({
      appId: 'APP', redirectUri: 'http://localhost:3000/cb', state: 'S', version: 'v23.0',
    }))
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v23.0/dialog/oauth')
    expect(url.searchParams.get('client_id')).toBe('APP')
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/cb')
    expect(url.searchParams.get('state')).toBe('S')
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('scope')).toBe(META_SCOPES.join(','))
  })
})

describe('exchangeCodeForLongLivedToken', () => {
  it('cambia el code por un token corto y luego por uno largo', async () => {
    server.use(
      http.get('https://graph.facebook.com/v23.0/oauth/access_token', ({ request }) => {
        const p = new URL(request.url).searchParams
        if (p.get('grant_type') === 'fb_exchange_token') {
          expect(p.get('fb_exchange_token')).toBe('SHORT')
          return HttpResponse.json({ access_token: 'LONG', token_type: 'bearer', expires_in: 5184000 })
        }
        expect(p.get('code')).toBe('CODE')
        expect(p.get('client_secret')).toBe('SECRET')
        return HttpResponse.json({ access_token: 'SHORT', token_type: 'bearer', expires_in: 3600 })
      }),
    )
    const now = new Date('2026-10-23T12:00:00Z')
    const token = await exchangeCodeForLongLivedToken({
      client: createGraphClient({ version: 'v23.0' }),
      appId: 'APP', appSecret: 'SECRET', redirectUri: 'http://localhost:3000/cb', code: 'CODE', now,
    })
    expect(token.accessToken).toBe('LONG')
    expect(token.expiresAt?.toISOString()).toBe('2026-12-22T12:00:00.000Z')
  })
})

describe('buildMetaAuthorizeUrl con configuración', () => {
  it('usa config_id en lugar de scope (Facebook Login for Business)', () => {
    const url = new URL(buildMetaAuthorizeUrl({ appId: 'APP', redirectUri: 'http://localhost:3000/cb', state: 'S', version: 'v26.0', configId: 'CFG' }))
    expect(url.searchParams.get('config_id')).toBe('CFG')
    expect(url.searchParams.get('scope')).toBeNull()
  })
})

describe('permisos de estadísticas', () => {
  it('META_SCOPES pide los de estadísticas, anuncios y bandeja', () => {
    expect(META_SCOPES).toEqual(expect.arrayContaining([
      'instagram_manage_insights', 'read_insights', 'ads_read', 'instagram_manage_comments',
      'pages_manage_engagement', 'pages_read_user_content', 'instagram_manage_messages', 'pages_messaging',
    ]))
  })
})
