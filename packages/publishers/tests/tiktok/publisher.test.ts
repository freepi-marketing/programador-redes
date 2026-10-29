import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createTikTokPublisher } from '../../src/tiktok/publisher'
import { ZERNIO_API } from '../../src/zernio/client'
import type { Checkpoint, MediaInput, PublishResult, TargetInput } from '../../src/types'
import { server, useMsw } from '../msw'

useMsw()
const tt = createTikTokPublisher()
const ctx = { accessToken: 'sk_test', accountId: 'acc1', meta: { via: 'zernio' } }
const vid: MediaInput = { kind: 'video', mime: 'video/mp4', width: 1080, height: 1920, durationSec: 20, sizeBytes: 1, videoCodec: 'h264', url: 'https://r2/v.mp4' }
const img = (n: number): MediaInput => ({ kind: 'image', mime: 'image/jpeg', width: 1080, height: 1920, durationSec: null, sizeBytes: 1, videoCodec: null, url: `https://r2/${n}.jpg` })
const target = (format: TargetInput['format'], media: MediaInput[], caption = 'Hola #viaje', options: Record<string, unknown> = {}): TargetInput => ({ format, caption, options, media })
const cp = (r: PublishResult) => (r.kind === 'pending' ? r.checkpoint : null) as Checkpoint
const entry = (o: Record<string, unknown>) => ({ platform: 'tiktok', ...o })

describe('TikTok vía Zernio', () => {
  it('primero pide el punto sin retorno con una llave de idempotencia', async () => {
    const r = await tt.publish(target('video', [vid]), ctx, null)
    expect(r).toMatchObject({ kind: 'pending', commit: true, retryInSec: 0, checkpoint: { step: 'committing' } })
    expect(typeof (cp(r) as { key: string }).key).toBe('string')
  })

  it('video: manda publishNow con tiktokSettings y termina con el link', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, async ({ request }) => {
      expect(request.headers.get('idempotency-key')).toBe('k1')
      expect(await request.json()).toEqual({
        content: 'Hola #viaje',
        mediaItems: [{ type: 'video', url: 'https://r2/v.mp4' }],
        platforms: [{ platform: 'tiktok', accountId: 'acc1' }],
        tiktokSettings: { privacy_level: 'SELF_ONLY', allow_comment: false, allow_duet: true, allow_stitch: true, content_preview_confirmed: true, express_consent_given: true },
        publishNow: true,
      })
      return HttpResponse.json({ post: { _id: 'p1', status: 'published', platforms: [entry({ status: 'published', platformPostId: '7300', platformPostUrl: 'https://www.tiktok.com/@freepiio/video/7300' })] } }, { status: 201 })
    }))
    const t = target('video', [vid], 'Hola #viaje', { tiktok: { privacy: 'SELF_ONLY', allowComment: false } })
    expect(await tt.publish(t, ctx, { step: 'committing', key: 'k1', fresh: true })).toEqual({ kind: 'done', externalId: '7300', permalink: 'https://www.tiktok.com/@freepiio/video/7300' })
  })

  it('fotos: título corto sin hashtags y el texto completo en description', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, async ({ request }) => {
      const body = (await request.json()) as { content: string; mediaItems: unknown[]; tiktokSettings: Record<string, unknown> }
      expect(body.content).toBe('Fin de semana en la costa')
      expect(body.mediaItems).toEqual([{ type: 'image', url: 'https://r2/1.jpg' }, { type: 'image', url: 'https://r2/2.jpg' }])
      expect(body.tiktokSettings).toEqual({
        privacy_level: 'PUBLIC_TO_EVERYONE', allow_comment: true, media_type: 'photo', photo_cover_index: 0,
        description: 'Fin de semana en la costa #viaje https://x.com\nSegunda línea', auto_add_music: true,
        content_preview_confirmed: true, express_consent_given: true,
      })
      return HttpResponse.json({ post: { _id: 'p2', status: 'published', platforms: [entry({ status: 'published', platformPostId: '7301', platformPostUrl: 'https://www.tiktok.com/@x/photo/7301' })] } }, { status: 201 })
    }))
    const t = target('photo_carousel', [img(1), img(2)], 'Fin de semana en la costa #viaje https://x.com\nSegunda línea')
    expect(await tt.publish(t, ctx, { step: 'committing', key: 'k2', fresh: true })).toMatchObject({ kind: 'done', externalId: '7301' })
  })

  it('publicado sin link todavía: espera y consulta hasta que llega', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ post: { _id: 'p3', status: 'published', platforms: [entry({ status: 'published', platformPostId: null, platformPostUrl: null })] } }, { status: 201 })))
    const r1 = await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k3', fresh: true })
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'resolving', postId: 'p3', externalId: null, polls: 0 }, retryInSec: 60 })
    server.use(http.get(`${ZERNIO_API}/posts/p3`, () => HttpResponse.json({ post: { _id: 'p3', status: 'published', platforms: [entry({ status: 'published', platformPostId: '7302', platformPostUrl: 'https://www.tiktok.com/@x/video/7302' })] } })))
    expect(await tt.publish(target('video', [vid]), ctx, cp(r1))).toEqual({ kind: 'done', externalId: '7302', permalink: 'https://www.tiktok.com/@x/video/7302' })
  })

  it('tras 20 consultas sin link lo da por publicado sin link', async () => {
    server.use(http.get(`${ZERNIO_API}/posts/p4`, () => HttpResponse.json({ post: { _id: 'p4', status: 'published', platforms: [entry({ status: 'published' })] } })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'resolving', postId: 'p4', externalId: null, polls: 19 })).toEqual({ kind: 'done', externalId: null, permalink: null })
  })

  it('Zernio dice que falló: deshace el compromiso para reintentar con otra llave', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ post: { _id: 'p5', status: 'failed', platforms: [entry({ status: 'failed', error: 'Video too short', errorCategory: 'user_content' })] } }, { status: 207 })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k5', fresh: true })).toEqual({
      kind: 'error', category: 'content', message: 'TikTok rechazó la publicación: Video too short', notApplied: true, revertTo: null,
    })
  })

  it('cuenta vencida en Zernio pausa la cuenta', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ post: { _id: 'p6', status: 'failed', platforms: [entry({ status: 'failed', error: 'Token expired', errorCategory: 'auth_expired' })] } }, { status: 207 })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k6', fresh: true })).toMatchObject({ kind: 'error', category: 'account', notApplied: true })
  })

  it('llave inválida (401) es error de cuenta sin publicar', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ error: 'Invalid API key' }, { status: 401 })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k7', fresh: true })).toMatchObject({ kind: 'error', category: 'account', notApplied: true, revertTo: null })
  })

  it('400 o 409 es error de contenido sin publicar', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ error: 'Duplicate content' }, { status: 409 })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k8', fresh: true })).toMatchObject({ kind: 'error', category: 'content', notApplied: true })
  })

  it('5xx o red: transitorio y conserva la llave (el reintento no duplica)', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ error: 'boom' }, { status: 502 })))
    const r = await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k9', fresh: true })
    expect(r).toMatchObject({ kind: 'error', category: 'transient', retryInSec: 60 })
    expect(r).not.toHaveProperty('notApplied')
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.error()))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k9' })).toMatchObject({ kind: 'error', category: 'transient' })
  })

  it('sigue en proceso: consulta más tarde', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ post: { _id: 'p10', status: 'publishing', platforms: [entry({ status: 'processing' })] } }, { status: 201 })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k10', fresh: true })).toEqual({
      kind: 'pending', checkpoint: { step: 'resolving', postId: 'p10', externalId: null, polls: 0 }, retryInSec: 60,
    })
  })

  it('en proceso por más de 40 consultas: revisión', async () => {
    server.use(http.get(`${ZERNIO_API}/posts/p11`, () => HttpResponse.json({ post: { _id: 'p11', status: 'publishing', platforms: [entry({ status: 'processing' })] } })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'resolving', postId: 'p11', externalId: null, polls: 39 })).toMatchObject({ kind: 'error', category: 'uncertain' })
  })
})
