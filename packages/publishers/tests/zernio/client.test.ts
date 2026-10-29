import { describe, expect, it, vi } from 'vitest'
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

  it('ZernioError trae el código del cuerpo y Retry-After en segundos', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ error: 'In progress', code: 'idempotency_conflict' }, { status: 409, headers: { 'Retry-After': '7' } })))
    await expect(zernio.createPost({}, 'k')).rejects.toMatchObject({ status: 409, code: 'idempotency_conflict', retryAfterSec: 7 })
    server.use(http.get(`${ZERNIO_API}/accounts`, () => HttpResponse.json({ error: 'boom' }, { status: 500 })))
    await expect(zernio.listAccounts('tiktok')).rejects.toMatchObject({ status: 500, code: null, retryAfterSec: null })
  })

  it('createPost acepta { post } o el objeto suelto, y platforms falta = []', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ _id: 'p3', status: 'publishing' }, { status: 201 })))
    expect(await zernio.createPost({}, 'k')).toEqual({ status: 201, post: { _id: 'p3', status: 'publishing', platforms: [] } })
    server.use(http.get(`${ZERNIO_API}/posts/p4`, () => HttpResponse.json({ post: { _id: 'p4', status: 'publishing' } })))
    expect((await zernio.getPost('p4')).platforms).toEqual([])
  })

  it('las consultas usan un tiempo límite corto (30 s) y crear uno largo', async () => {
    const seen: number[] = []
    const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      seen.push(ms)
      return new AbortController().signal
    })
    server.use(
      http.get(`${ZERNIO_API}/posts/p5`, () => HttpResponse.json({ _id: 'p5', status: 'published', platforms: [] })),
      http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ _id: 'p6', status: 'published', platforms: [] })),
    )
    try {
      await zernio.getPost('p5')
      await zernio.createPost({}, 'k')
    } finally {
      spy.mockRestore()
    }
    expect(seen).toEqual([30_000, 300_000])
  })
})
