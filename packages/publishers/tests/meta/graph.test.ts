import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { delay, http, HttpResponse } from 'msw'
import { createGraphClient, GraphError } from '../../src/meta/graph'
import { server, useMsw } from '../msw'

useMsw()
const client = createGraphClient({ version: 'v23.0' })

describe('createGraphClient', () => {
  it('hace GET con los parámetros y devuelve el JSON', async () => {
    server.use(
      http.get('https://graph.facebook.com/v23.0/me', ({ request }) => {
        const params = new URL(request.url).searchParams
        return HttpResponse.json({ id: '1', fields: params.get('fields'), token: params.get('access_token') })
      }),
    )
    const res = await client.get<{ id: string; fields: string; token: string }>('/me', {
      access_token: 'T', fields: 'id,name', skip: undefined,
    })
    expect(res).toEqual({ id: '1', fields: 'id,name', token: 'T' })
  })

  it('puede hablar con otro host de Graph (Instagram)', async () => {
    server.use(http.get('https://graph.instagram.com/v26.0/me', () => HttpResponse.json({ ok: true })))
    const igClient = createGraphClient({ version: 'v26.0', host: 'graph.instagram.com' })
    expect(await igClient.get('me', { access_token: 'T' })).toEqual({ ok: true })
  })

  it('un 200 con cuerpo null se trata como {} (sin TypeError)', async () => {
    server.use(http.get('https://graph.facebook.com/v23.0/me', () => new HttpResponse('null', { status: 200, headers: { 'Content-Type': 'application/json' } })))
    await expect(client.get('/me', { access_token: 'T' })).resolves.toEqual({})
  })

  it('convierte el error de Graph en GraphError con code y subcode', async () => {
    server.use(
      http.get('https://graph.facebook.com/v23.0/me', () =>
        HttpResponse.json(
          { error: { message: 'Error validating access token', type: 'OAuthException', code: 190, error_subcode: 463 } },
          { status: 400 },
        ),
      ),
    )
    const err = await client.get('me', { access_token: 'T' }).catch((e) => e)
    expect(err).toBeInstanceOf(GraphError)
    expect(err).toMatchObject({ status: 400, code: 190, subcode: 463, message: 'Error validating access token' })
  })

  it('tolera respuestas que no son JSON', async () => {
    server.use(http.get('https://graph.facebook.com/v23.0/me', () => new HttpResponse('Bad Gateway', { status: 502 })))
    const err = (await client.get('me', {}).catch((e) => e)) as GraphError
    expect(err).toBeInstanceOf(GraphError)
    expect(err.status).toBe(502)
  })
})

describe('createGraphClient con app secret', () => {
  const secretClient = createGraphClient({ version: 'v26.0', appSecret: 'SECRETO' })
  const proof = createHmac('sha256', 'SECRETO').update('TOKEN').digest('hex')

  it('firma GET con appsecret_proof', async () => {
    server.use(
      http.get('https://graph.facebook.com/v26.0/me', ({ request }) =>
        HttpResponse.json({ proof: new URL(request.url).searchParams.get('appsecret_proof') }),
      ),
    )
    expect(await secretClient.get('me', { access_token: 'TOKEN' })).toEqual({ proof })
  })

  it('manda POST como formulario, con appsecret_proof', async () => {
    server.use(
      http.post('https://graph.facebook.com/v26.0/123/media', async ({ request }) => {
        const form = new URLSearchParams(await request.text())
        return HttpResponse.json({ image_url: form.get('image_url'), is_carousel_item: form.get('is_carousel_item'), proof: form.get('appsecret_proof') })
      }),
    )
    expect(await secretClient.post('123/media', { access_token: 'TOKEN', image_url: 'https://x/a.jpg', is_carousel_item: true }))
      .toEqual({ image_url: 'https://x/a.jpg', is_carousel_item: 'true', proof })
  })

  it('manda encabezados a rupload sin cuerpo', async () => {
    server.use(
      http.post('https://rupload.facebook.com/video-upload/v26.0/987', ({ request }) =>
        HttpResponse.json({ auth: request.headers.get('authorization'), fileUrl: request.headers.get('file_url') }),
      ),
    )
    expect(await secretClient.postUrl('https://rupload.facebook.com/video-upload/v26.0/987', { Authorization: 'OAuth TOKEN', file_url: 'https://r2/v.mp4' }))
      .toEqual({ auth: 'OAuth TOKEN', fileUrl: 'https://r2/v.mp4' })
  })

  it('expone el mensaje para el usuario de Meta', async () => {
    server.use(
      http.post('https://graph.facebook.com/v26.0/123/media', () =>
        HttpResponse.json({ error: { message: 'Invalid parameter', code: 100, error_subcode: 2207009, error_user_msg: 'La proporción no es válida.' } }, { status: 400 }),
      ),
    )
    const err = (await secretClient.post('123/media', { access_token: 'TOKEN' }).catch((e) => e)) as GraphError
    expect(err.userMessage).toBe('La proporción no es válida.')
    expect(err.subcode).toBe(2207009)
  })
})

describe('createGraphClient: timeout por llamada', () => {
  it('un timeoutMs corto en la llamada gana al del cliente', async () => {
    const c = createGraphClient({ version: 'v26.0', timeoutMs: 10_000 })
    server.use(http.get('https://graph.facebook.com/v26.0/lento', async () => {
      await delay(300)
      return HttpResponse.json({ ok: true })
    }))
    const err = await c.get('lento', {}, { timeoutMs: 20 }).catch((e) => e)
    expect(err).toMatchObject({ name: 'TimeoutError' })
  })

  it('un timeoutMs largo en la llamada deja terminar subidas lentas (post y postUrl)', async () => {
    const c = createGraphClient({ version: 'v26.0', timeoutMs: 20 })
    server.use(
      http.post('https://graph.facebook.com/v26.0/111/videos', async () => {
        await delay(100)
        return HttpResponse.json({ id: 'V1' })
      }),
      http.post('https://rupload.facebook.com/video-upload/v26.0/V1', async () => {
        await delay(100)
        return HttpResponse.json({ success: true })
      }),
    )
    expect(await c.post('111/videos', {}, { timeoutMs: 5_000 })).toEqual({ id: 'V1' })
    expect(await c.postUrl('https://rupload.facebook.com/video-upload/v26.0/V1', {}, { timeoutMs: 5_000 })).toEqual({ success: true })
  })
})

describe('onResponse', () => {
  it('expone los encabezados, también en un error', async () => {
    server.use(http.get('https://graph.facebook.com/v23.0/x', () => HttpResponse.json({ error: { message: 'no', code: 80001 } }, { status: 400, headers: { 'x-business-use-case-usage': '{}' } })))
    const seen: (string | null)[] = []
    await expect(client.get('x', {}, { onResponse: (r) => seen.push(r.headers.get('x-business-use-case-usage')) })).rejects.toMatchObject({ code: 80001 })
    expect(seen).toEqual(['{}'])
  })
})
