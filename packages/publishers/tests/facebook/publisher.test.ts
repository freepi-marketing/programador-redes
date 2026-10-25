import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient } from '../../src/meta/graph'
import { createFacebookPublisher } from '../../src/facebook/publisher'
import type { Checkpoint, MediaInput, PublishResult, TargetInput } from '../../src/types'
import { server, useMsw } from '../msw'

useMsw()
const G = 'https://graph.facebook.com/v26.0'
const fb = createFacebookPublisher(createGraphClient({ version: 'v26.0' }))
const ctx = { accessToken: 'PAGE_TOKEN', accountId: '111', meta: {} }
const img = (n: number): MediaInput => ({ kind: 'image', mime: 'image/jpeg', width: 1080, height: 1350, durationSec: null, sizeBytes: 1, videoCodec: null, url: `https://r2/${n}.jpg` })
const vid: MediaInput = { kind: 'video', mime: 'video/mp4', width: 1080, height: 1920, durationSec: 20, sizeBytes: 1, videoCodec: 'h264', url: 'https://r2/v.mp4' }
const target = (format: TargetInput['format'], media: MediaInput[], caption = 'Hola'): TargetInput => ({ format, caption, options: {}, media })
const cp = (r: PublishResult) => (r.kind === 'pending' ? r.checkpoint : null) as Checkpoint
/** Lo que hace el motor tras guardar un checkpoint con commit: lo vuelve a pasar con fresh (sin guardarlo). */
const fresh = (r: PublishResult): Checkpoint => {
  expect(r).toMatchObject({ kind: 'pending', commit: true, retryInSec: 0 })
  return { ...cp(r), fresh: true }
}
const permalink = (id: string) => http.get(`${G}/${id}`, () => HttpResponse.json({ permalink_url: `/${id}/posts/x` }))
const NOT_SURE = 'No se pudo confirmar si salió en Facebook; revisa la página antes de reintentar.'

describe('Facebook: publicaciones', () => {
  it('texto solo: pasa por el punto sin retorno y luego va al feed', async () => {
    server.use(
      http.post(`${G}/111/feed`, async ({ request }) => {
        expect(new URLSearchParams(await request.text()).get('message')).toBe('Hola')
        return HttpResponse.json({ id: '111_1' })
      }),
      permalink('111_1'),
    )
    const t = target('post', [])
    const r1 = await fb.publish(t, ctx, null)
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'committing', action: 'feed-text' }, retryInSec: 0, commit: true })
    expect(await fb.publish(t, ctx, fresh(r1))).toEqual({ kind: 'done', externalId: '111_1', permalink: 'https://www.facebook.com/111_1/posts/x' })
  })

  it('una foto va a /photos con su texto', async () => {
    server.use(
      http.post(`${G}/111/photos`, async ({ request }) => {
        const f = new URLSearchParams(await request.text())
        expect([f.get('url'), f.get('caption')]).toEqual(['https://r2/1.jpg', 'Hola'])
        return HttpResponse.json({ id: 'PH1', post_id: '111_2' })
      }),
      permalink('111_2'),
    )
    const t = target('post', [img(1)])
    const r1 = await fb.publish(t, ctx, null)
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'committing', action: 'photo' }, retryInSec: 0, commit: true })
    expect(await fb.publish(t, ctx, fresh(r1))).toMatchObject({ kind: 'done', externalId: '111_2' })
  })

  it('varias fotos: las sube sin publicar, una por paso, y luego publica con attached_media', async () => {
    let feedForm: URLSearchParams | null = null
    let n = 0
    server.use(
      http.post(`${G}/111/photos`, async ({ request }) => {
        expect(new URLSearchParams(await request.text()).get('published')).toBe('false')
        return HttpResponse.json({ id: `F${++n}` })
      }),
      http.post(`${G}/111/feed`, async ({ request }) => {
        feedForm = new URLSearchParams(await request.text())
        return HttpResponse.json({ id: '111_3' })
      }),
      permalink('111_3'),
    )
    const t = target('post', [img(1), img(2)])
    const r1 = await fb.publish(t, ctx, null)
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'photos', photoIds: ['F1'] }, retryInSec: 0 })
    const r2 = await fb.publish(t, ctx, cp(r1))
    expect(r2).toEqual({ kind: 'pending', checkpoint: { step: 'committing', action: 'feed-photos', photoIds: ['F1', 'F2'] }, retryInSec: 0, commit: true })
    expect(await fb.publish(t, ctx, fresh(r2))).toMatchObject({ kind: 'done', externalId: '111_3' })
    expect(feedForm!.get('attached_media[1]')).toBe(JSON.stringify({ media_fbid: 'F2' }))
  })

  it('un checkpoint "photos" completo del formato anterior queda por revisar (el worker viejo pudo caerse publicando)', async () => {
    let calls = 0
    server.use(http.post(`${G}/111/feed`, () => (calls++, HttpResponse.json({ id: '111_3' }))))
    expect(await fb.publish(target('post', [img(1), img(2)]), ctx, { step: 'photos', photoIds: ['F1', 'F2'] }))
      .toEqual({ kind: 'error', category: 'uncertain', message: NOT_SURE })
    expect(calls).toBe(0)
  })
})

describe('Facebook: video del feed', () => {
  it('sube a /videos tras el punto sin retorno y sondea hasta que se publica', async () => {
    let polls = 0
    server.use(
      http.post(`${G}/111/videos`, async ({ request }) => {
        const f = new URLSearchParams(await request.text())
        expect([f.get('file_url'), f.get('description')]).toEqual(['https://r2/v.mp4', 'Hola'])
        return HttpResponse.json({ id: 'FV1' })
      }),
      http.get(`${G}/FV1`, ({ request }) => {
        if (new URL(request.url).searchParams.get('fields') !== 'status') return HttpResponse.json({ permalink_url: '/watch/FV1' })
        return ++polls < 2
          ? HttpResponse.json({ status: { video_status: 'processing', publishing_phase: { status: 'not_started' } } })
          : HttpResponse.json({ status: { video_status: 'ready', publishing_phase: { status: 'complete', publish_status: 'published' } } })
      }),
    )
    const t = target('video', [vid])
    const r1 = await fb.publish(t, ctx, null)
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'committing', action: 'video' }, retryInSec: 0, commit: true })
    const r2 = await fb.publish(t, ctx, fresh(r1))
    expect(r2).toEqual({ kind: 'pending', checkpoint: { step: 'processing', videoId: 'FV1', polls: 0 }, retryInSec: 30 })
    const r3 = await fb.publish(t, ctx, cp(r2))
    expect(r3).toEqual({ kind: 'pending', checkpoint: { step: 'processing', videoId: 'FV1', polls: 1 }, retryInSec: 30 })
    expect(await fb.publish(t, ctx, cp(r3))).toEqual({ kind: 'done', externalId: 'FV1', permalink: 'https://www.facebook.com/watch/FV1' })
  })

  it('un error de procesamiento del video es un problema del archivo', async () => {
    server.use(http.get(`${G}/FV2`, () => HttpResponse.json({ status: { video_status: 'error', processing_phase: { status: 'error', error: { message: 'Códec no soportado' } } } })))
    const r = await fb.publish(target('video', [vid]), ctx, { step: 'processing', videoId: 'FV2', polls: 0 })
    expect(r).toMatchObject({ kind: 'error', category: 'content' })
    expect(r.kind === 'error' && r.message).toContain('Códec no soportado')
  })
})

describe('Facebook: reels', () => {
  it('start → rupload con file_url → punto sin retorno → finish → espera a que se publique', async () => {
    const headers: Record<string, string | null> = {}
    server.use(
      http.post(`${G}/111/video_reels`, async ({ request }) => {
        const f = new URLSearchParams(await request.text())
        if (f.get('upload_phase') === 'start') return HttpResponse.json({ video_id: 'V1', upload_url: 'https://rupload.facebook.com/video-upload/v26.0/V1' })
        expect([f.get('upload_phase'), f.get('video_id'), f.get('video_state'), f.get('description')]).toEqual(['finish', 'V1', 'PUBLISHED', 'Hola'])
        return HttpResponse.json({ success: true })
      }),
      http.post('https://rupload.facebook.com/video-upload/v26.0/V1', ({ request }) => {
        headers.auth = request.headers.get('authorization')
        headers.file = request.headers.get('file_url')
        return HttpResponse.json({ success: true })
      }),
      http.get(`${G}/V1`, ({ request }) =>
        new URL(request.url).searchParams.get('fields') === 'status'
          ? HttpResponse.json({ status: { video_status: 'ready', publishing_phase: { status: 'complete', publish_status: 'published' } } })
          : HttpResponse.json({ permalink_url: '/reel/V1' }),
      ),
    )
    const t = target('reel', [vid])
    const r1 = await fb.publish(t, ctx, null)
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'uploading', videoId: 'V1', uploadUrl: 'https://rupload.facebook.com/video-upload/v26.0/V1' }, retryInSec: 0 })
    const r2 = await fb.publish(t, ctx, cp(r1))
    expect(r2).toEqual({ kind: 'pending', checkpoint: { step: 'committing', action: 'reel-finish', videoId: 'V1' }, retryInSec: 0, commit: true })
    expect(headers).toEqual({ auth: 'OAuth PAGE_TOKEN', file: 'https://r2/v.mp4' })
    const r3 = await fb.publish(t, ctx, fresh(r2))
    expect(r3).toEqual({ kind: 'pending', checkpoint: { step: 'processing', videoId: 'V1', polls: 0 }, retryInSec: 30 })
    expect(await fb.publish(t, ctx, cp(r3))).toEqual({ kind: 'done', externalId: 'V1', permalink: 'https://www.facebook.com/reel/V1' })
  })

  it('un checkpoint "uploaded" del formato anterior pasa al punto sin retorno sin llamar a Meta', async () => {
    expect(await fb.publish(target('reel', [vid]), ctx, { step: 'uploaded', videoId: 'V1' }))
      .toEqual({ kind: 'pending', checkpoint: { step: 'committing', action: 'reel-finish', videoId: 'V1' }, retryInSec: 0, commit: true })
  })

  it('un error de procesamiento es un problema del archivo', async () => {
    server.use(http.get(`${G}/V2`, () => HttpResponse.json({ status: { video_status: 'error', processing_phase: { status: 'error', error: { message: 'Formato inválido' } } } })))
    const r = await fb.publish(target('reel', [vid]), ctx, { step: 'processing', videoId: 'V2', polls: 0 })
    expect(r).toMatchObject({ kind: 'error', category: 'content' })
    expect(r.kind === 'error' && r.message).toContain('Formato inválido')
  })

  it('en processing, un video vencido no se vuelve a subir: queda por revisar', async () => {
    server.use(http.get(`${G}/V3`, () => HttpResponse.json({ status: { video_status: 'expired' } })))
    const r = await fb.publish(target('reel', [vid]), ctx, { step: 'processing', videoId: 'V3', polls: 0 })
    expect(r).toMatchObject({ kind: 'error', category: 'uncertain' })
    expect(r.kind === 'error' && r.restart).toBeFalsy()
  })

  it('en processing, agotar los sondeos queda por revisar, no se reinicia', async () => {
    server.use(http.get(`${G}/V4`, () => HttpResponse.json({ status: { video_status: 'processing', publishing_phase: { status: 'in_progress' } } })))
    const r = await fb.publish(target('reel', [vid]), ctx, { step: 'processing', videoId: 'V4', polls: 39 })
    expect(r).toMatchObject({ kind: 'error', category: 'uncertain' })
    expect(r.kind === 'error' && r.restart).toBeFalsy()
  })

  it('en processing, una falla temporal al consultar el estado se reintenta sin reiniciar', async () => {
    server.use(http.get(`${G}/V5`, () => HttpResponse.json({ error: { message: 'Service unavailable', code: 2 } }, { status: 503 })))
    const r = await fb.publish(target('reel', [vid]), ctx, { step: 'processing', videoId: 'V5', polls: 3 })
    expect(r).toMatchObject({ kind: 'error', category: 'transient' })
    expect(r.kind === 'error' && r.restart).toBeFalsy()
  })

  it('un estado desconocido queda por revisar, no se reinicia', async () => {
    const r = await fb.publish(target('reel', [vid]), ctx, { step: 'photos', photoIds: [] })
    expect(r).toMatchObject({ kind: 'error', category: 'uncertain' })
    expect(r.kind === 'error' && r.restart).toBeFalsy()
  })
})

describe('Facebook: stories', () => {
  it('foto: la sube sin publicar, pasa por el punto sin retorno y la manda a photo_stories', async () => {
    server.use(
      http.post(`${G}/111/photos`, async ({ request }) => {
        expect(new URLSearchParams(await request.text()).get('published')).toBe('false')
        return HttpResponse.json({ id: 'SP1' })
      }),
      http.post(`${G}/111/photo_stories`, async ({ request }) => {
        expect(new URLSearchParams(await request.text()).get('photo_id')).toBe('SP1')
        return HttpResponse.json({ success: true, post_id: 'ST1' })
      }),
    )
    const t = target('story', [img(1)])
    const r1 = await fb.publish(t, ctx, null)
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'committing', action: 'photo-story', photoId: 'SP1' }, retryInSec: 0, commit: true })
    expect(await fb.publish(t, ctx, fresh(r1))).toEqual({ kind: 'done', externalId: 'ST1', permalink: null })
  })

  it('un checkpoint "story-photo" del formato anterior queda por revisar sin llamar a Meta', async () => {
    let calls = 0
    server.use(http.post(`${G}/111/photo_stories`, () => (calls++, HttpResponse.json({ post_id: 'ST1' }))))
    expect(await fb.publish(target('story', [img(1)]), ctx, { step: 'story-photo', photoId: 'SP1' }))
      .toEqual({ kind: 'error', category: 'uncertain', message: NOT_SURE })
    expect(calls).toBe(0)
  })

  it('video: start → rupload → punto sin retorno → finish', async () => {
    server.use(
      http.post(`${G}/111/video_stories`, async ({ request }) => {
        const f = new URLSearchParams(await request.text())
        return f.get('upload_phase') === 'start'
          ? HttpResponse.json({ video_id: 'SV1', upload_url: 'https://rupload.facebook.com/video-upload/v26.0/SV1' })
          : HttpResponse.json({ success: true, post_id: 'ST2' })
      }),
      http.post('https://rupload.facebook.com/video-upload/v26.0/SV1', () => HttpResponse.json({ success: true })),
    )
    const t = target('story', [vid])
    const r1 = await fb.publish(t, ctx, null)
    const r2 = await fb.publish(t, ctx, cp(r1))
    expect(r2).toEqual({ kind: 'pending', checkpoint: { step: 'committing', action: 'video-story-finish', videoId: 'SV1' }, retryInSec: 0, commit: true })
    expect(await fb.publish(t, ctx, fresh(r2))).toEqual({ kind: 'done', externalId: 'ST2', permalink: null })
  })
})

interface Irreversible {
  action: string
  target: TargetInput
  checkpoint: Checkpoint
  path: string
  ok: Record<string, unknown>
  expected: Record<string, unknown>
  /** La respuesta 200 trae el id de lo publicado (reel-finish solo responde success: el id ya es el del video). */
  needsId: boolean
}

const irreversibles: Irreversible[] = [
  { action: 'feed-text', target: target('post', []), checkpoint: { step: 'committing', action: 'feed-text' }, path: '111/feed', ok: { id: '111_1' }, expected: { kind: 'done', externalId: '111_1' }, needsId: true },
  { action: 'photo', target: target('post', [img(1)]), checkpoint: { step: 'committing', action: 'photo' }, path: '111/photos', ok: { id: 'PH1', post_id: '111_2' }, expected: { kind: 'done', externalId: '111_2' }, needsId: true },
  { action: 'feed-photos', target: target('post', [img(1), img(2)]), checkpoint: { step: 'committing', action: 'feed-photos', photoIds: ['F1', 'F2'] }, path: '111/feed', ok: { id: '111_3' }, expected: { kind: 'done', externalId: '111_3' }, needsId: true },
  { action: 'video', target: target('video', [vid]), checkpoint: { step: 'committing', action: 'video' }, path: '111/videos', ok: { id: 'FV1' }, expected: { kind: 'pending', checkpoint: { step: 'processing', videoId: 'FV1', polls: 0 }, retryInSec: 30 }, needsId: true },
  { action: 'photo-story', target: target('story', [img(1)]), checkpoint: { step: 'committing', action: 'photo-story', photoId: 'SP1' }, path: '111/photo_stories', ok: { success: true, post_id: 'ST1' }, expected: { kind: 'done', externalId: 'ST1' }, needsId: true },
  { action: 'video-story-finish', target: target('story', [vid]), checkpoint: { step: 'committing', action: 'video-story-finish', videoId: 'SV1' }, path: '111/video_stories', ok: { success: true, post_id: 'ST2' }, expected: { kind: 'done', externalId: 'ST2' }, needsId: true },
  { action: 'reel-finish', target: target('reel', [vid]), checkpoint: { step: 'committing', action: 'reel-finish', videoId: 'V1' }, path: '111/video_reels', ok: { success: true }, expected: { kind: 'pending', checkpoint: { step: 'processing', videoId: 'V1', polls: 0 }, retryInSec: 30 }, needsId: false },
]

describe.each(irreversibles)('Facebook: punto sin retorno de $action', ({ target: t, checkpoint, path, ok, expected, needsId }) => {
  const anyPermalink = http.get(`${G}/:id`, ({ params }) => HttpResponse.json({ permalink_url: `/${String(params.id)}` }))

  it('con fresh publica una sola vez y no devuelve fresh en el checkpoint', async () => {
    let calls = 0
    server.use(http.post(`${G}/${path}`, () => (calls++, HttpResponse.json(ok))), anyPermalink)
    const r = await fb.publish(t, ctx, { ...checkpoint, fresh: true })
    expect(r).toMatchObject(expected)
    expect(calls).toBe(1)
    if (r.kind === 'pending') expect(r.checkpoint).not.toHaveProperty('fresh')
  })

  it('sin fresh (el worker se cayó en el punto sin retorno) no vuelve a publicar: uncertain', async () => {
    let calls = 0
    server.use(http.post(`${G}/${path}`, () => (calls++, HttpResponse.json(ok))))
    expect(await fb.publish(t, ctx, checkpoint)).toEqual({ kind: 'error', category: 'uncertain', message: NOT_SURE })
    expect(calls).toBe(0)
  })

  it('un 5xx con fresh es uncertain', async () => {
    server.use(http.post(`${G}/${path}`, () => HttpResponse.json({ error: { message: 'An unknown error occurred', code: 1 } }, { status: 500 })))
    expect(await fb.publish(t, ctx, { ...checkpoint, fresh: true })).toMatchObject({ kind: 'error', category: 'uncertain' })
  })

  it('un timeout con fresh es uncertain', async () => {
    const timingOut = createFacebookPublisher(createGraphClient({
      version: 'v26.0',
      fetch: async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') },
    }))
    expect(await timingOut.publish(t, ctx, { ...checkpoint, fresh: true })).toMatchObject({ kind: 'error', category: 'uncertain' })
  })

  it('una falla de red con fresh es uncertain', async () => {
    const offline = createFacebookPublisher(createGraphClient({
      version: 'v26.0',
      fetch: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: new Error('ECONNRESET') }) },
    }))
    expect(await offline.publish(t, ctx, { ...checkpoint, fresh: true })).toMatchObject({ kind: 'error', category: 'uncertain' })
  })

  it('un 4xx de contenido con fresh es content y no se aplicó: vuelve a ready', async () => {
    server.use(http.post(`${G}/${path}`, () => HttpResponse.json({ error: { message: 'Invalid parameter', code: 100, error_user_msg: 'Texto inválido' } }, { status: 400 })))
    expect(await fb.publish(t, ctx, { ...checkpoint, fresh: true }))
      .toMatchObject({ kind: 'error', category: 'content', notApplied: true, revertTo: { ...checkpoint, step: 'ready' } })
  })

  it('un límite de llamadas con fresh es temporal y no se aplicó: vuelve a ready', async () => {
    server.use(http.post(`${G}/${path}`, () => HttpResponse.json({ error: { message: 'Rate limit', code: 32 } }, { status: 400 })))
    expect(await fb.publish(t, ctx, { ...checkpoint, fresh: true }))
      .toMatchObject({ kind: 'error', category: 'transient', notApplied: true, revertTo: { ...checkpoint, step: 'ready' } })
  })

  it('ready vuelve al punto sin retorno sin llamar a Meta', async () => {
    let calls = 0
    server.use(http.post(`${G}/${path}`, () => (calls++, HttpResponse.json(ok))))
    expect(await fb.publish(t, ctx, { ...checkpoint, step: 'ready' }))
      .toEqual({ kind: 'pending', checkpoint, retryInSec: 0, commit: true })
    expect(calls).toBe(0)
  })

  it('las fallas ambiguas no se marcan como no aplicadas', async () => {
    server.use(http.post(`${G}/${path}`, () => HttpResponse.json({ error: { message: 'Unknown', code: 2 } }, { status: 503 })))
    const r = await fb.publish(t, ctx, { ...checkpoint, fresh: true })
    expect(r.kind === 'error' && r.notApplied).toBeFalsy()
  })

  it.runIf(needsId)('un 200 sin id con fresh es uncertain', async () => {
    server.use(http.post(`${G}/${path}`, () => HttpResponse.json({ success: true })))
    expect(await fb.publish(t, ctx, { ...checkpoint, fresh: true })).toMatchObject({ kind: 'error', category: 'uncertain' })
  })
})

describe('Facebook: errores', () => {
  it('un permiso faltante es un problema de la cuenta', async () => {
    server.use(http.post(`${G}/111/feed`, () => HttpResponse.json({ error: { message: 'Requires pages_manage_posts', code: 200 } }, { status: 403 })))
    expect(await fb.publish(target('post', []), ctx, { step: 'committing', action: 'feed-text', fresh: true }))
      .toMatchObject({ kind: 'error', category: 'account', notApplied: true, revertTo: { step: 'ready', action: 'feed-text' } })
  })

  it('una falla temporal al subir fotos sin publicar sigue siendo temporal (aún no hay nada publicado)', async () => {
    server.use(http.post(`${G}/111/photos`, () => HttpResponse.json({ error: { message: 'Service unavailable', code: 2 } }, { status: 503 })))
    expect(await fb.publish(target('post', [img(1), img(2)]), ctx, null)).toMatchObject({ kind: 'error', category: 'transient' })
  })
})
