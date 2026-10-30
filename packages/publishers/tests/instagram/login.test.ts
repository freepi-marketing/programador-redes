import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient, GraphError } from '../../src/meta/graph'
import { buildInstagramAuthorizeUrl, exchangeInstagramCode, fetchInstagramProfile, INSTAGRAM_SCOPES, refreshInstagramToken } from '../../src/instagram/login'
import { server, useMsw } from '../msw'

useMsw()
const now = new Date('2026-10-28T12:00:00Z')

describe('Business Login for Instagram', () => {
  it('arma la URL de autorización', () => {
    const url = new URL(buildInstagramAuthorizeUrl({ appId: 'APP', redirectUri: 'https://x/cb', state: 'S' }))
    expect(url.origin + url.pathname).toBe('https://www.instagram.com/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'APP', redirect_uri: 'https://x/cb', response_type: 'code', state: 'S', scope: INSTAGRAM_SCOPES.join(','),
    })
  })

  it.each([
    ['plana', { access_token: 'SHORT', user_id: 1, permissions: ['instagram_business_basic'] }],
    ['en data[0]', { data: [{ access_token: 'SHORT', user_id: 1, permissions: 'instagram_business_basic' }] }],
  ])('cambia el código por un token largo (respuesta %s)', async (_name, shortBody) => {
    server.use(
      http.post('https://api.instagram.com/oauth/access_token', async ({ request }) => {
        const form = new URLSearchParams(await request.text())
        expect(Object.fromEntries(form)).toMatchObject({ client_id: 'APP', client_secret: 'SECRET', grant_type: 'authorization_code', redirect_uri: 'https://x/cb', code: 'CODE' })
        return HttpResponse.json(shortBody)
      }),
      http.get('https://graph.instagram.com/access_token', ({ request }) => {
        const p = new URL(request.url).searchParams
        expect(Object.fromEntries(p)).toMatchObject({ grant_type: 'ig_exchange_token', client_secret: 'SECRET', access_token: 'SHORT' })
        return HttpResponse.json({ access_token: 'LONG', token_type: 'bearer', expires_in: 5184000 })
      }),
    )
    const token = await exchangeInstagramCode({ appId: 'APP', appSecret: 'SECRET', redirectUri: 'https://x/cb', code: 'CODE', now })
    expect(token).toEqual({ accessToken: 'LONG', expiresAt: new Date(now.getTime() + 5184000 * 1000) })
  })

  it('un código inválido lanza GraphError con el mensaje de Instagram', async () => {
    server.use(http.post('https://api.instagram.com/oauth/access_token', () => HttpResponse.json({ error_type: 'OAuthException', code: 400, error_message: 'Invalid code' }, { status: 400 })))
    await expect(exchangeInstagramCode({ appId: 'A', appSecret: 'S', redirectUri: 'r', code: 'bad', now })).rejects.toMatchObject({ name: 'GraphError', message: 'Invalid code' })
  })

  it('renueva un token largo', async () => {
    server.use(
      http.get('https://graph.instagram.com/refresh_access_token', ({ request }) => {
        const p = new URL(request.url).searchParams
        expect(Object.fromEntries(p)).toMatchObject({ grant_type: 'ig_refresh_token', access_token: 'LONG' })
        return HttpResponse.json({ access_token: 'LONG2', token_type: 'bearer', expires_in: 5184000 })
      }),
    )
    expect(await refreshInstagramToken('LONG', { now })).toEqual({ accessToken: 'LONG2', expiresAt: new Date(now.getTime() + 5184000 * 1000) })
  })

  it('una renovación rechazada trae el código de Meta', async () => {
    server.use(http.get('https://graph.instagram.com/refresh_access_token', () => HttpResponse.json({ error: { message: 'Session expired', code: 190 } }, { status: 400 })))
    const err = await refreshInstagramToken('OLD', { now }).catch((e) => e)
    expect(err).toBeInstanceOf(GraphError)
    expect((err as GraphError).code).toBe(190)
  })

  it('lee el perfil con el id de la cuenta como texto (17 dígitos)', async () => {
    server.use(
      http.get('https://graph.instagram.com/v26.0/me', () =>
        new HttpResponse('{"user_id":17841400000000001,"username":"freeby.mx","profile_picture_url":"https://cdn/p.jpg","account_type":"BUSINESS","id":"999"}', {
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    const client = createGraphClient({ version: 'v26.0', host: 'graph.instagram.com' })
    expect(await fetchInstagramProfile(client, 'LONG')).toEqual({ userId: '17841400000000001', username: 'freeby.mx', pictureUrl: 'https://cdn/p.jpg', accountType: 'BUSINESS' })
  })
})

describe('permisos de estadísticas', () => {
  it('INSTAGRAM_SCOPES pide insights, comentarios y mensajes', () => {
    expect(INSTAGRAM_SCOPES).toEqual(expect.arrayContaining([
      'instagram_business_manage_insights', 'instagram_business_manage_comments', 'instagram_business_manage_messages',
    ]))
  })
})
