import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createZernioClient, ZERNIO_API, ZernioError } from '../../src/zernio/client'
import { server, useMsw } from '../msw'

useMsw()
const zernio = createZernioClient('sk_test')

describe('cliente de Zernio', () => {
  it('lista cuentas con la llave en Authorization', async () => {
    server.use(http.get(`${ZERNIO_API}/accounts`, ({ request }) => {
      expect(request.headers.get('authorization')).toBe('Bearer sk_test')
      expect(new URL(request.url).searchParams.get('platform')).toBe('tiktok')
      return HttpResponse.json({ accounts: [{ _id: 'a1', platform: 'tiktok', username: 'freepiio', displayName: 'Freepiio', isActive: true }] })
    }))
    expect(await zernio.listAccounts('tiktok')).toEqual([{ _id: 'a1', platform: 'tiktok', username: 'freepiio', displayName: 'Freepiio', isActive: true }])
  })

  it('crea con Idempotency-Key y devuelve el código (207 = alguna red falló)', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, async ({ request }) => {
      expect(request.headers.get('idempotency-key')).toBe('k1')
      expect(await request.json()).toMatchObject({ publishNow: true })
      return HttpResponse.json({ post: { _id: 'p1', status: 'failed', platforms: [] } }, { status: 207 })
    }))
    expect(await zernio.createPost({ publishNow: true }, 'k1')).toEqual({ status: 207, post: { _id: 'p1', status: 'failed', platforms: [] } })
  })

  it('getPost acepta { post } o el objeto suelto', async () => {
    server.use(http.get(`${ZERNIO_API}/posts/p1`, () => HttpResponse.json({ post: { _id: 'p1', status: 'published', platforms: [] } })))
    expect((await zernio.getPost('p1'))._id).toBe('p1')
    server.use(http.get(`${ZERNIO_API}/posts/p2`, () => HttpResponse.json({ _id: 'p2', status: 'published', platforms: [] })))
    expect((await zernio.getPost('p2'))._id).toBe('p2')
  })

  it('los 4xx/5xx lanzan ZernioError con el código y el mensaje', async () => {
    server.use(http.get(`${ZERNIO_API}/accounts`, () => HttpResponse.json({ error: 'Invalid API key' }, { status: 401 })))
    await expect(zernio.listAccounts('tiktok')).rejects.toMatchObject({ name: 'ZernioError', status: 401, message: 'Invalid API key' })
    expect(new ZernioError('x', 500, null)).toBeInstanceOf(Error)
  })
})
