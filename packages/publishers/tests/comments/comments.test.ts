import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { deleteGraphComment, facebookComments, hideGraphComment, instagramComments, sendGraphReply, sendTikTokReply, tiktokComments } from '../../src/comments/readers'
import { COMMENT_TEXT_LIMIT } from '../../src/rules'
import { createGraphClient, DEFAULT_GRAPH_VERSION, GraphError } from '../../src/meta/graph'
import { createZernioClient, ZERNIO_API, ZernioError } from '../../src/zernio/client'
import { server, useMsw } from '../msw'

useMsw()
const G = `https://graph.facebook.com/${DEFAULT_GRAPH_VERSION}`
const I = `https://graph.instagram.com/${DEFAULT_GRAPH_VERSION}`
const graph = createGraphClient()
const since = new Date('2026-10-01T00:00:00Z')

describe('Instagram', () => {
  const reader = () => instagramComments(graph, { externalId: 'IG', username: 'marca' }, 'T')

  it('lista publicaciones con su conteo', async () => {
    let params = new URLSearchParams()
    server.use(http.get(`${G}/IG/media`, ({ request }) => {
      params = new URL(request.url).searchParams
      return HttpResponse.json({ data: [{ id: 'm1', caption: 'Hola', permalink: 'https://ig/m1', thumbnail_url: 'https://cdn/t.jpg', media_url: 'https://cdn/m.mp4', timestamp: '2026-10-20T12:00:00+0000', comments_count: 3 }] })
    }))
    expect(await reader().listPosts(since)).toEqual([{ externalId: 'm1', publishedAt: '2026-10-20T12:00:00+0000', caption: 'Hola', permalink: 'https://ig/m1', thumbnailUrl: 'https://cdn/t.jpg', commentCount: 3 }])
    expect(params.get('fields')).toContain('comments_count')
    expect(params.get('since')).toBe(String(since.getTime() / 1000))
    expect(params.get('limit')).toBe('50')
  })

  it('pagina la lista hasta 100 publicaciones', async () => {
    const seen: (string | null)[] = []
    server.use(http.get(`${G}/IG/media`, ({ request }) => {
      seen.push(new URL(request.url).searchParams.get('after'))
      const n = seen.length
      return HttpResponse.json({
        data: Array.from({ length: 50 }, (_, i) => ({ id: `m${n}-${i}`, timestamp: '2026-10-20T12:00:00+0000', comments_count: 0 })),
        paging: { next: `https://evil.example/?after=p${n}&access_token=OTRO` },
      })
    }))
    expect(await reader().listPosts(since)).toHaveLength(100)
    expect(seen).toEqual([null, 'p1'])
  })

  it('un conteo que no llega es sin dato, no cero', async () => {
    server.use(http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [{ id: 'm1', timestamp: '2026-10-20T12:00:00+0000' }] })))
    expect((await reader().listPosts(since))[0]!.commentCount).toBeNull()
  })

  it('aplana comentarios y respuestas y reconoce los propios por usuario', async () => {
    let fields = ''
    server.use(http.get(`${G}/m1/comments`, ({ request }) => {
      fields = new URL(request.url).searchParams.get('fields')!
      return HttpResponse.json({ data: [
        { id: 'c1', text: 'Hola', username: 'ana', timestamp: '2026-10-20T13:00:00+0000', replies: { data: [{ id: 'r1', text: 'Gracias', username: 'MARCA', timestamp: '2026-10-20T14:00:00+0000' }] } },
        { id: 'c2', text: 'Otro', timestamp: '2026-10-20T15:00:00+0000' },
      ] })
    }))
    expect(await reader().listComments('m1')).toEqual([
      { externalId: 'c1', parentExternalId: null, authorName: 'ana', text: 'Hola', commentedAt: '2026-10-20T13:00:00+0000', isOwn: false },
      { externalId: 'r1', parentExternalId: 'c1', authorName: 'MARCA', text: 'Gracias', commentedAt: '2026-10-20T14:00:00+0000', isOwn: true },
      { externalId: 'c2', parentExternalId: null, authorName: null, text: 'Otro', commentedAt: '2026-10-20T15:00:00+0000', isOwn: false },
    ])
    for (const field of ['id', 'text', 'username', 'timestamp', 'replies']) expect(fields).toContain(field)
  })

  it('sigue páginas hasta el tope, sin reenviar el token de la URL de Meta', async () => {
    const seen: (string | null)[] = []
    server.use(http.get(`${G}/m1/comments`, ({ request }) => {
      const url = new URL(request.url)
      seen.push(url.searchParams.get('after'))
      const n = seen.length
      return HttpResponse.json({ data: [{ id: `c${n}`, text: 'x', timestamp: '2026-10-20T13:00:00+0000' }], paging: { next: `https://evil.example/?after=p${n}&access_token=OTRO` } })
    }))
    expect(await reader().listComments('m1')).toHaveLength(3)
    expect(seen).toEqual([null, 'p1', 'p2'])
  })

  it('usa el host del cliente que recibe (login de Instagram)', async () => {
    server.use(http.get(`${I}/m1/comments`, () => HttpResponse.json({ data: [] })))
    const direct = createGraphClient({ host: 'graph.instagram.com' })
    expect(await instagramComments(direct, { externalId: 'IG', username: 'marca' }, 'T').listComments('m1')).toEqual([])
  })

  it('se detiene si Meta avisa que va sobre la cuota', async () => {
    server.use(http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [] }, { headers: { 'x-business-use-case-usage': JSON.stringify({ a: [{ call_count: 90 }] }) } })))
    const r = reader()
    expect(r.overQuota()).toBe(false)
    await r.listPosts(since)
    expect(r.overQuota()).toBe(true)
  })

  it('los errores llegan a quien llama', async () => {
    server.use(http.get(`${G}/m1/comments`, () => HttpResponse.json({ error: { message: 'x', code: 190 } }, { status: 400 })))
    await expect(reader().listComments('m1')).rejects.toBeInstanceOf(GraphError)
  })
})

describe('Facebook', () => {
  const reader = () => facebookComments(graph, { externalId: 'PAGE' }, 'T')

  it('el conteo incluye respuestas (filter stream) en una sola llamada', async () => {
    let fields = ''
    server.use(http.get(`${G}/PAGE/published_posts`, ({ request }) => {
      fields = new URL(request.url).searchParams.get('fields')!
      return HttpResponse.json({ data: [{ id: 'PAGE_1', message: 'Hola', permalink_url: 'https://fb/1', full_picture: 'https://cdn/1.jpg', created_time: '2026-10-20T12:00:00+0000', comments: { data: [], summary: { total_count: 4 } } }] })
    }))
    expect(await reader().listPosts(since)).toEqual([{ externalId: 'PAGE_1', publishedAt: '2026-10-20T12:00:00+0000', caption: 'Hola', permalink: 'https://fb/1', thumbnailUrl: 'https://cdn/1.jpg', commentCount: 4 }])
    expect(fields).toContain('comments.filter(stream).summary(true).limit(0)')
  })

  it('pagina la lista y una página corta sin siguiente termina', async () => {
    let calls = 0
    server.use(http.get(`${G}/PAGE/published_posts`, () => {
      calls++
      return HttpResponse.json(calls === 1
        ? { data: [{ id: 'PAGE_1', created_time: '2026-10-20T12:00:00+0000' }], paging: { next: 'https://x/?after=2' } }
        : { data: [{ id: 'PAGE_2', created_time: '2026-09-17T12:00:00+0000' }] })
    }))
    expect((await reader().listPosts(since)).map((p) => p.externalId)).toEqual(['PAGE_1', 'PAGE_2'])
    expect(calls).toBe(2)
  })

  it('pide todos los niveles, lo más nuevo primero, y soporta que no venga `from`', async () => {
    let params = new URLSearchParams()
    server.use(http.get(`${G}/PAGE_1/comments`, ({ request }) => {
      params = new URL(request.url).searchParams
      return HttpResponse.json({ data: [
        { id: 'c1', message: 'Sin nombre', created_time: '2026-10-20T13:00:00+0000' },
        { id: 'c2', message: 'Con nombre', created_time: '2026-10-20T14:00:00+0000', from: { id: '9', name: 'Ana' }, parent: { id: 'c1' } },
        { id: 'c3', message: 'Nuestra', created_time: '2026-10-20T15:00:00+0000', from: { id: 'PAGE', name: 'Marca' }, parent: { id: 'c1' } },
      ] })
    }))
    expect(await reader().listComments('PAGE_1')).toEqual([
      { externalId: 'c1', parentExternalId: null, authorName: null, text: 'Sin nombre', commentedAt: '2026-10-20T13:00:00+0000', isOwn: false },
      { externalId: 'c2', parentExternalId: 'c1', authorName: 'Ana', text: 'Con nombre', commentedAt: '2026-10-20T14:00:00+0000', isOwn: false },
      { externalId: 'c3', parentExternalId: 'c1', authorName: 'Marca', text: 'Nuestra', commentedAt: '2026-10-20T15:00:00+0000', isOwn: true },
    ])
    expect(params.get('filter')).toBe('stream')
    expect(params.get('order')).toBe('reverse_chronological')
  })
})

describe('TikTok por Zernio', () => {
  const zernio = createZernioClient('KEY')
  const reader = () => tiktokComments(zernio, { externalId: 'zacc', username: 'marca' })

  it('lista publicaciones con su conteo para esa cuenta', async () => {
    let params = new URLSearchParams()
    let auth = ''
    server.use(http.get(`${ZERNIO_API}/inbox/comments`, ({ request }) => {
      params = new URL(request.url).searchParams
      auth = request.headers.get('authorization')!
      return HttpResponse.json({ data: [{ id: 'v1', platform: 'tiktok', accountId: 'zacc', content: 'Hola', picture: 'https://cdn/p.jpg', permalink: 'https://tt/v1', createdTime: '2026-10-20T12:00:00Z', commentCount: 2 }, { id: 'ajena', accountId: 'otra', createdTime: '2026-10-20T12:00:00Z', commentCount: 9 }], pagination: { hasMore: false } })
    }))
    expect(await reader().listPosts(since)).toEqual([{ externalId: 'v1', publishedAt: '2026-10-20T12:00:00Z', caption: 'Hola', permalink: 'https://tt/v1', thumbnailUrl: 'https://cdn/p.jpg', commentCount: 2 }])
    expect(params.get('platform')).toBe('tiktok')
    expect(params.get('accountId')).toBe('zacc')
    expect(params.get('since')).toBe(since.toISOString())
    expect(auth).toBe('Bearer KEY')
  })

  it('aplana respuestas en línea y soporta formas parciales de `from`', async () => {
    server.use(http.get(`${ZERNIO_API}/inbox/comments/v1`, ({ request }) => {
      expect(new URL(request.url).searchParams.get('accountId')).toBe('zacc')
      return HttpResponse.json({ comments: [
        { id: 'c1', message: 'Hola', createdTime: '2026-10-20T13:00:00Z', from: { name: 'Ana' }, replies: [{ id: 'r1', message: 'Gracias', createdTime: '2026-10-20T14:00:00Z', from: { username: 'marca' } }] },
        { id: 'c2', message: 'Otro', createdTime: '2026-10-20T15:00:00Z' },
        { id: 'c3', message: 'Nuestro', createdTime: '2026-10-20T16:00:00Z', from: { username: 'x', isOwner: true } },
      ], pagination: { hasMore: false } })
    }))
    expect(await reader().listComments('v1')).toEqual([
      { externalId: 'c1', parentExternalId: null, authorName: 'Ana', text: 'Hola', commentedAt: '2026-10-20T13:00:00Z', isOwn: false },
      { externalId: 'r1', parentExternalId: 'c1', authorName: 'marca', text: 'Gracias', commentedAt: '2026-10-20T14:00:00Z', isOwn: true },
      { externalId: 'c2', parentExternalId: null, authorName: null, text: 'Otro', commentedAt: '2026-10-20T15:00:00Z', isOwn: false },
      { externalId: 'c3', parentExternalId: null, authorName: 'x', text: 'Nuestro', commentedAt: '2026-10-20T16:00:00Z', isOwn: true },
    ])
  })

  it('una cuenta sin acceso a la bandeja de Zernio da un error con su código', async () => {
    server.use(http.get(`${ZERNIO_API}/inbox/comments`, () => HttpResponse.json({ error: 'nope', code: 'PLATFORM_LIMITATION' }, { status: 400 })))
    await expect(reader().listPosts(since)).rejects.toMatchObject({ code: 'PLATFORM_LIMITATION' })
  })
})

describe('responder', () => {
  it('Instagram: POST /{comentario}/replies con message', async () => {
    let body = new URLSearchParams()
    server.use(http.post(`${G}/c1/replies`, async ({ request }) => {
      body = new URLSearchParams(await request.text())
      return HttpResponse.json({ id: '17873440459141021' })
    }))
    expect(await sendGraphReply(graph, 'instagram', 'c1', 'Gracias', 'T')).toEqual({ externalId: '17873440459141021' })
    expect(body.get('message')).toBe('Gracias')
    expect(body.get('access_token')).toBe('T')
  })

  it('Facebook: POST /{comentario}/comments con message', async () => {
    server.use(http.post(`${G}/c1/comments`, () => HttpResponse.json({ id: 'r1' })))
    expect(await sendGraphReply(graph, 'facebook', 'c1', 'Gracias', 'T')).toEqual({ externalId: 'r1' })
  })

  it('sin id en la respuesta, el envío salió pero no se puede guardar el id', async () => {
    server.use(http.post(`${G}/c1/comments`, () => HttpResponse.json({})))
    expect(await sendGraphReply(graph, 'facebook', 'c1', 'Gracias', 'T')).toEqual({ externalId: null })
  })

  it('TikTok: POST con llave de idempotencia y el comentario en el cuerpo', async () => {
    let body: unknown
    let key: string | null = null
    server.use(http.post(`${ZERNIO_API}/inbox/comments/v1`, async ({ request }) => {
      body = await request.json()
      key = request.headers.get('idempotency-key')
      return HttpResponse.json({ data: { commentId: 'r1' } })
    }))
    expect(await sendTikTokReply(createZernioClient('KEY'), { accountId: 'zacc', postId: 'v1', commentId: 'c1', text: 'Gracias', idempotencyKey: 'k' })).toEqual({ externalId: 'r1' })
    expect(body).toEqual({ accountId: 'zacc', commentId: 'c1', message: 'Gracias' })
    expect(key).toBe('k')
  })

  it('un 429 de Zernio queda como ZernioError', async () => {
    server.use(http.post(`${ZERNIO_API}/inbox/comments/v1`, () => HttpResponse.json({ error: 'x' }, { status: 429 })))
    await expect(sendTikTokReply(createZernioClient('KEY'), { accountId: 'a', postId: 'v1', commentId: 'c', text: 't', idempotencyKey: 'k' })).rejects.toBeInstanceOf(ZernioError)
  })

  it('hay límite de texto por red', () => {
    expect(COMMENT_TEXT_LIMIT).toEqual({ instagram: 2200, facebook: 8000, tiktok: 150 })
  })
})

describe('publicaciones por id (anuncios)', () => {
  const ig = (batch = true) => instagramComments(graph, { externalId: 'IG', username: 'marca', batch }, 'T')
  const fb = () => facebookComments(graph, { externalId: 'P' }, 'T')
  const media = (id: string) => ({ id, caption: 'x', timestamp: '2026-10-20T12:00:00+0000', comments_count: 2 })

  it('Instagram: una llamada con ids y conteo', async () => {
    const calls: URLSearchParams[] = []
    server.use(http.get(`${G}/`, ({ request }) => {
      calls.push(new URL(request.url).searchParams)
      return HttpResponse.json({ m1: media('m1'), m2: media('m2') })
    }))
    const { posts, failed } = await ig().fetchPosts(['m1', 'm2'])
    expect(posts.map((p) => [p.externalId, p.commentCount])).toEqual([['m1', 2], ['m2', 2]])
    expect(failed).toEqual([])
    expect(calls).toHaveLength(1)
    expect(calls[0]!.get('ids')).toBe('m1,m2')
    expect(calls[0]!.get('fields')).toContain('comments_count')
  })

  it('Facebook: pide el total con filter(stream)', async () => {
    let fields: string | null = ''
    server.use(http.get(`${G}/`, ({ request }) => {
      fields = new URL(request.url).searchParams.get('fields')
      return HttpResponse.json({ P_1: { id: 'P_1', created_time: '2026-10-20T12:00:00+0000', comments: { summary: { total_count: 4 } } }, P_2: { id: 'P_2', created_time: '2026-10-20T12:00:00+0000' } })
    }))
    const { posts } = await fb().fetchPosts(['P_1', 'P_2'])
    expect(posts[0]!.commentCount).toBe(4)
    expect(posts[1]!.commentCount).toBeNull()
    expect(fields).toContain('comments.filter(stream).summary(true).limit(0)')
  })

  it('un id malo no tumba el lote: se aísla', async () => {
    const bad = () => HttpResponse.json({ error: { code: 100, message: 'no existe' } }, { status: 400 })
    server.use(
      http.get(`${G}/`, ({ request }) => {
        const ids = new URL(request.url).searchParams.get('ids')!.split(',')
        return ids.includes('malo') ? bad() : HttpResponse.json(Object.fromEntries(ids.map((id) => [id, media(id)])))
      }),
      http.get(`${G}/malo`, bad),
      http.get(`${G}/m3`, () => HttpResponse.json(media('m3'))),
    )
    const { posts, failed } = await ig().fetchPosts(['m1', 'm2', 'm3', 'malo'])
    expect(posts.map((p) => p.externalId).sort()).toEqual(['m1', 'm2', 'm3'])
    expect(failed).toEqual(['malo'])
  })

  it('10/200 sobre un lote se detiene y prueba un solo id', async () => {
    const deny = () => HttpResponse.json({ error: { code: 200, message: 'sin permiso' } }, { status: 400 })
    let batches = 0
    server.use(http.get(`${G}/`, () => { batches++; return deny() }), http.get(`${G}/m1`, deny))
    expect(await ig().fetchPosts(['m1', 'm2', 'm3'])).toEqual({ posts: [], failed: ['m1'], stopped: true })
    expect(batches).toBe(1)
  })

  it('un token rechazado sí se propaga', async () => {
    server.use(http.get(`${G}/`, () => HttpResponse.json({ error: { code: 190, message: 'x' } }, { status: 400 })))
    await expect(ig().fetchPosts(['m1', 'm2'])).rejects.toBeInstanceOf(GraphError)
  })

  it('sin lotes va de una en una y promete pocas por corrida', async () => {
    server.use(http.get(`${G}/m1`, () => HttpResponse.json(media('m1'))), http.get(`${G}/m2`, () => HttpResponse.json(media('m2'))))
    const r = ig(false)
    expect(r.directLookups).toBe(10)
    expect((await r.fetchPosts(['m1', 'm2'])).posts).toHaveLength(2)
  })

  it('dueño de un medio de Instagram', async () => {
    server.use(http.get(`${G}/m1`, () => HttpResponse.json({ id: 'm1', owner: { id: 'ig9' } })))
    expect(await ig().ownerOf('m1')).toBe('ig9')
  })
})

describe('Moderación de comentarios en Meta', () => {
  it('elimina un comentario por DELETE con access_token', async () => {
    let token: string | null = null
    server.use(http.delete(`${G}/c1`, ({ request }) => {
      token = new URL(request.url).searchParams.get('access_token')
      return HttpResponse.json({ success: true })
    }))
    await deleteGraphComment(graph, 'c1', 'T')
    expect(token).toBe('T')
  })

  it('si el comentario ya no existe en Meta (100/33 o 404), cuenta como eliminado', async () => {
    server.use(
      http.delete(`${G}/c-gone`, () => HttpResponse.json({ error: { code: 100, error_subcode: 33, message: 'missing' } }, { status: 400 })),
      http.delete(`${G}/c-404`, () => HttpResponse.json({ error: { message: 'not found' } }, { status: 404 })),
    )
    await expect(deleteGraphComment(graph, 'c-gone', 'T')).resolves.toBeUndefined()
    await expect(deleteGraphComment(graph, 'c-404', 'T')).resolves.toBeUndefined()
  })

  it('oculta en Instagram con hide=true y en Facebook con is_hidden=true', async () => {
    const bodies: Record<string, string> = {}
    server.use(
      http.post(`${I}/ig-c1`, async ({ request }) => {
        bodies.ig = await request.text()
        return HttpResponse.json({ success: true })
      }),
      http.post(`${G}/fb-c1`, async ({ request }) => {
        bodies.fb = await request.text()
        return HttpResponse.json({ success: true })
      }),
    )
    const direct = createGraphClient({ host: 'graph.instagram.com' })
    await hideGraphComment(direct, 'instagram', 'ig-c1', true, 'T1')
    await hideGraphComment(graph, 'facebook', 'fb-c1', true, 'T2')
    expect(new URLSearchParams(bodies.ig).get('hide')).toBe('true')
    expect(new URLSearchParams(bodies.ig).get('access_token')).toBe('T1')
    expect(new URLSearchParams(bodies.fb).get('is_hidden')).toBe('true')
    expect(new URLSearchParams(bodies.fb).get('access_token')).toBe('T2')
  })
})
