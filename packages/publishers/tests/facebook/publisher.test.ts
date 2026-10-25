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
const permalink = (id: string) => http.get(`${G}/${id}`, () => HttpResponse.json({ permalink_url: `/${id}/posts/x` }))

describe('Facebook: publicaciones', () => {
  it('texto solo va al feed', async () => {
    server.use(
      http.post(`${G}/111/feed`, async ({ request }) => {
        expect(new URLSearchParams(await request.text()).get('message')).toBe('Hola')
        return HttpResponse.json({ id: '111_1' })
      }),
      permalink('111_1'),
    )
    expect(await fb.publish(target('post', []), ctx, null)).toEqual({ kind: 'done', externalId: '111_1', permalink: 'https://www.facebook.com/111_1/posts/x' })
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
    expect(await fb.publish(target('post', [img(1)]), ctx, null)).toMatchObject({ kind: 'done', externalId: '111_2' })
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
    expect(r2).toEqual({ kind: 'pending', checkpoint: { step: 'photos', photoIds: ['F1', 'F2'] }, retryInSec: 0 })
    expect(await fb.publish(t, ctx, cp(r2))).toMatchObject({ kind: 'done', externalId: '111_3' })
    expect(feedForm!.get('attached_media[1]')).toBe(JSON.stringify({ media_fbid: 'F2' }))
  })
})

describe('Facebook: reels', () => {
  it('start → rupload con file_url → finish → espera a que se publique', async () => {
    const headers: Record<string, string | null> = {}
    server.use(
      http.post(`${G}/111/video_reels`, async ({ request }) => {
        const f = new URLSearchParams(await request.text())
        if (f.get('upload_phase') === 'start') return HttpResponse.json({ video_id: 'V1', upload_url: 'https://rupload.facebook.com/video-upload/v26.0/V1' })
        expect([f.get('upload_phase'), f.get('video_state'), f.get('description')]).toEqual(['finish', 'PUBLISHED', 'Hola'])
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
    expect(r2).toEqual({ kind: 'pending', checkpoint: { step: 'uploaded', videoId: 'V1' }, retryInSec: 0 })
    expect(headers).toEqual({ auth: 'OAuth PAGE_TOKEN', file: 'https://r2/v.mp4' })
    const r3 = await fb.publish(t, ctx, cp(r2))
    expect(r3).toEqual({ kind: 'pending', checkpoint: { step: 'processing', videoId: 'V1', polls: 0 }, retryInSec: 30 })
    expect(await fb.publish(t, ctx, cp(r3))).toEqual({ kind: 'done', externalId: 'V1', permalink: 'https://www.facebook.com/reel/V1' })
  })

  it('un error de procesamiento es un problema del archivo', async () => {
    server.use(http.get(`${G}/V2`, () => HttpResponse.json({ status: { video_status: 'error', processing_phase: { status: 'error', error: { message: 'Formato inválido' } } } })))
    const r = await fb.publish(target('reel', [vid]), ctx, { step: 'processing', videoId: 'V2', polls: 0 })
    expect(r).toMatchObject({ kind: 'error', category: 'content' })
    expect(r.kind === 'error' && r.message).toContain('Formato inválido')
  })
})

describe('Facebook: stories', () => {
  it('foto: la sube sin publicar y la manda a photo_stories', async () => {
    server.use(
      http.post(`${G}/111/photos`, () => HttpResponse.json({ id: 'SP1' })),
      http.post(`${G}/111/photo_stories`, async ({ request }) => {
        expect(new URLSearchParams(await request.text()).get('photo_id')).toBe('SP1')
        return HttpResponse.json({ success: true, post_id: 'ST1' })
      }),
    )
    const t = target('story', [img(1)])
    const r1 = await fb.publish(t, ctx, null)
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'story-photo', photoId: 'SP1' }, retryInSec: 0 })
    expect(await fb.publish(t, ctx, cp(r1))).toEqual({ kind: 'done', externalId: 'ST1', permalink: null })
  })

  it('video: start → rupload → finish', async () => {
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
    expect(await fb.publish(t, ctx, cp(r2))).toEqual({ kind: 'done', externalId: 'ST2', permalink: null })
  })
})

describe('Facebook: errores', () => {
  it('un permiso faltante es un problema de la cuenta', async () => {
    server.use(http.post(`${G}/111/feed`, () => HttpResponse.json({ error: { message: 'Requires pages_manage_posts', code: 200 } }, { status: 403 })))
    expect(await fb.publish(target('post', []), ctx, null)).toMatchObject({ kind: 'error', category: 'account' })
  })
})
