import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient } from '../../src/meta/graph'
import { createInstagramPublisher } from '../../src/instagram/publisher'
import type { Checkpoint, MediaInput, PublishResult, TargetInput } from '../../src/types'
import { server, useMsw } from '../msw'

useMsw()
const G = 'https://graph.facebook.com/v26.0'
const NOW = '2026-10-24T12:00:00.000Z'
const ig = createInstagramPublisher(createGraphClient({ version: 'v26.0' }), { now: () => new Date(NOW) })
const ctx = { accessToken: 'PAGE_TOKEN', accountId: '1784', meta: {} }
const img: MediaInput = { kind: 'image', mime: 'image/jpeg', width: 1080, height: 1350, durationSec: null, sizeBytes: 1, videoCodec: null, url: 'https://r2/a.jpg' }
const vid: MediaInput = { kind: 'video', mime: 'video/mp4', width: 1080, height: 1920, durationSec: 20, sizeBytes: 1, videoCodec: 'h264', url: 'https://r2/v.mp4' }
const target = (format: TargetInput['format'], media: MediaInput[], caption = 'Hola'): TargetInput => ({ format, caption, options: {}, media })
const cp = (r: PublishResult) => (r.kind === 'pending' ? r.checkpoint : null) as Checkpoint
/** Hora de Instagram (formato "+0000") desplazada en segundos respecto a NOW. */
const at = (sec: number) => new Date(Date.parse(NOW) + sec * 1000).toISOString().replace(/\.\d{3}Z$/, '+0000')

describe('Instagram: publicación de una imagen', () => {
  it('crea el contenedor (con startedAt), publica y devuelve el permalink', async () => {
    const calls: string[] = []
    server.use(
      http.post(`${G}/1784/media`, async ({ request }) => {
        const f = new URLSearchParams(await request.text())
        calls.push(`media image_url=${f.get('image_url')} caption=${f.get('caption')}`)
        return HttpResponse.json({ id: 'C1' })
      }),
      http.get(`${G}/C1`, () => HttpResponse.json({ status_code: 'FINISHED' })),
      http.post(`${G}/1784/media_publish`, async ({ request }) => {
        calls.push(`publish ${new URLSearchParams(await request.text()).get('creation_id')}`)
        return HttpResponse.json({ id: 'M1' })
      }),
      http.get(`${G}/M1`, () => HttpResponse.json({ permalink: 'https://instagram.com/p/abc' })),
    )
    const t = target('post', [img])
    const r1 = await ig.publish(t, ctx, null)
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'container', containerId: 'C1', polls: 0, startedAt: NOW }, retryInSec: 0 })
    const r2 = await ig.publish(t, ctx, cp(r1))
    expect(r2).toEqual({ kind: 'pending', checkpoint: { step: 'published', mediaId: 'M1' }, retryInSec: 0 })
    expect(await ig.publish(t, ctx, cp(r2))).toEqual({ kind: 'done', externalId: 'M1', permalink: 'https://instagram.com/p/abc' })
    expect(calls).toEqual(['media image_url=https://r2/a.jpg caption=Hola', 'publish C1'])
  })

  it('si no se puede leer el permalink, igual queda publicada', async () => {
    server.use(http.get(`${G}/M2`, () => HttpResponse.json({ error: { message: 'Service unavailable', code: 2 } }, { status: 503 })))
    expect(await ig.publish(target('post', [img]), ctx, { step: 'published', mediaId: 'M2' }))
      .toEqual({ kind: 'done', externalId: 'M2', permalink: null })
  })

  it('media_publish con 200 sin id: sigue en container y el estado decide al reanudar', async () => {
    server.use(
      http.get(`${G}/C9`, () => HttpResponse.json({ status_code: 'FINISHED' })),
      http.post(`${G}/1784/media_publish`, () => HttpResponse.json({})),
    )
    const state = { step: 'container', containerId: 'C9', polls: 0, startedAt: NOW }
    expect(await ig.publish(target('post', [img]), ctx, state)).toEqual({ kind: 'pending', checkpoint: state, retryInSec: 30 })
  })
})

describe('Instagram: reels', () => {
  it('espera mientras Instagram procesa el video', async () => {
    server.use(
      http.post(`${G}/1784/media`, async ({ request }) => {
        const f = new URLSearchParams(await request.text())
        expect(f.get('media_type')).toBe('REELS')
        expect(f.get('share_to_feed')).toBe('true')
        return HttpResponse.json({ id: 'C2' })
      }),
      http.get(`${G}/C2`, () => HttpResponse.json({ status_code: 'IN_PROGRESS' })),
    )
    const t = target('reel', [vid])
    const r1 = await ig.publish(t, ctx, null)
    expect(r1).toMatchObject({ kind: 'pending', retryInSec: 30 })
    expect(await ig.publish(t, ctx, cp(r1))).toEqual({ kind: 'pending', checkpoint: { step: 'container', containerId: 'C2', polls: 1, startedAt: NOW }, retryInSec: 30 })
  })

  it('un error de procesamiento es un problema del archivo', async () => {
    server.use(http.get(`${G}/C3`, () => HttpResponse.json({ status_code: 'ERROR', status: 'Video demasiado corto' })))
    const r = await ig.publish(target('reel', [vid]), ctx, { step: 'container', containerId: 'C3', polls: 2 })
    expect(r).toMatchObject({ kind: 'error', category: 'content' })
    expect(r.kind === 'error' && r.message).toContain('Video demasiado corto')
  })

  it('un contenedor vencido se vuelve a crear', async () => {
    server.use(http.get(`${G}/C4`, () => HttpResponse.json({ status_code: 'EXPIRED' })))
    expect(await ig.publish(target('reel', [vid]), ctx, { step: 'container', containerId: 'C4', polls: 0 }))
      .toMatchObject({ kind: 'error', category: 'transient', restart: true })
  })
})

describe('Instagram: carrusel', () => {
  it('crea un hijo por paso, espera a que terminen y crea el padre con el texto', async () => {
    const children: string[] = []
    let parentForm: URLSearchParams | null = null
    server.use(
      http.post(`${G}/1784/media`, async ({ request }) => {
        const f = new URLSearchParams(await request.text())
        if (f.get('media_type') === 'CAROUSEL') {
          parentForm = f
          return HttpResponse.json({ id: 'P1' })
        }
        expect(f.get('is_carousel_item')).toBe('true')
        children.push(f.get('image_url') ?? `video:${f.get('video_url')}`)
        return HttpResponse.json({ id: `H${children.length}` })
      }),
      http.get(`${G}/:id`, () => HttpResponse.json({ status_code: 'FINISHED' })),
    )
    const t = target('carousel', [img, vid], 'Carrusel')
    const r1 = await ig.publish(t, ctx, null)
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'children', childIds: ['H1'], polls: 0 }, retryInSec: 0 })
    expect(children).toEqual(['https://r2/a.jpg'])
    const r2 = await ig.publish(t, ctx, cp(r1))
    expect(r2).toEqual({ kind: 'pending', checkpoint: { step: 'children', childIds: ['H1', 'H2'], polls: 0 }, retryInSec: 30 })
    expect(children).toEqual(['https://r2/a.jpg', 'video:https://r2/v.mp4'])
    const r3 = await ig.publish(t, ctx, cp(r2))
    expect(r3).toEqual({ kind: 'pending', checkpoint: { step: 'container', containerId: 'P1', polls: 0, startedAt: NOW }, retryInSec: 0 })
    expect(children).toHaveLength(2)
    expect(parentForm!.get('children')).toBe('H1,H2')
    expect(parentForm!.get('caption')).toBe('Carrusel')
  })

  it('solo imágenes: pasa a revisar los hijos de inmediato', async () => {
    server.use(http.post(`${G}/1784/media`, () => HttpResponse.json({ id: 'H2' })))
    expect(await ig.publish(target('carousel', [img, img]), ctx, { step: 'children', childIds: ['H1'], polls: 0 }))
      .toEqual({ kind: 'pending', checkpoint: { step: 'children', childIds: ['H1', 'H2'], polls: 0 }, retryInSec: 0 })
  })
})

describe('Instagram: recuperación cuando el contenedor ya se publicó', () => {
  const published = (id: string) => http.get(`${G}/${id}`, () => HttpResponse.json({ status_code: 'PUBLISHED' }))

  it('busca por texto normalizado dentro de la ventana de tiempo', async () => {
    let fields: string | null = null
    server.use(
      published('C5'),
      http.get(`${G}/1784/media`, ({ request }) => {
        fields = new URL(request.url).searchParams.get('fields')
        return HttpResponse.json({
          data: [
            { id: 'OTRO', caption: 'otra cosa', permalink: 'p0', timestamp: at(30) },
            { id: 'M5', caption: '  Hola\r\nmundo ', permalink: 'p5', timestamp: at(20) },
            { id: 'VIEJA', caption: 'Hola\nmundo', permalink: 'pv', timestamp: at(-86_400) },
          ],
        })
      }),
    )
    expect(await ig.publish(target('post', [img], 'Hola\nmundo'), ctx, { step: 'container', containerId: 'C5', polls: 0, startedAt: NOW }))
      .toEqual({ kind: 'done', externalId: 'M5', permalink: 'p5' })
    expect(fields).toBe('id,caption,permalink,timestamp,media_type')
  })

  it('sin coincidencia no adivina: done sin id ni permalink', async () => {
    server.use(
      published('C6'),
      http.get(`${G}/1784/media`, () =>
        HttpResponse.json({
          data: [
            { id: 'OTRO', caption: 'otra cosa', permalink: 'p0', timestamp: at(30) },
            { id: 'VIEJA', caption: 'Hola', permalink: 'pv', timestamp: at(-3600) },
          ],
        }),
      ),
    )
    expect(await ig.publish(target('post', [img]), ctx, { step: 'container', containerId: 'C6', polls: 0, startedAt: NOW }))
      .toEqual({ kind: 'done', externalId: null, permalink: null })
  })

  it('checkpoint del formato anterior (sin startedAt): exige el mismo texto, sin respaldo a ciegas', async () => {
    server.use(
      published('C7'),
      http.get(`${G}/1784/media`, () =>
        HttpResponse.json({ data: [{ id: 'OTRO', caption: 'otra cosa', permalink: 'p0' }, { id: 'M7', caption: 'Hola', permalink: 'p7' }] }),
      ),
    )
    expect(await ig.publish(target('post', [img]), ctx, { step: 'container', containerId: 'C7', polls: 0 }))
      .toEqual({ kind: 'done', externalId: 'M7', permalink: 'p7' })
    server.use(http.get(`${G}/1784/media`, () => HttpResponse.json({ data: [{ id: 'OTRO', caption: 'otra cosa', permalink: 'p0' }] })))
    expect(await ig.publish(target('post', [img]), ctx, { step: 'container', containerId: 'C7', polls: 0 }))
      .toEqual({ kind: 'done', externalId: null, permalink: null })
  })

  it('stories: toma la más antigua desde startedAt - 60 s', async () => {
    server.use(
      published('C8'),
      http.get(`${G}/1784/stories`, () =>
        HttpResponse.json({
          data: [
            { id: 'S3', permalink: 'ps3', timestamp: at(300) },
            { id: 'S2', permalink: 'ps2', timestamp: at(-30) },
            { id: 'S1', permalink: 'ps1', timestamp: at(-600) },
          ],
        }),
      ),
    )
    expect(await ig.publish(target('story', [img]), ctx, { step: 'container', containerId: 'C8', polls: 0, startedAt: NOW }))
      .toEqual({ kind: 'done', externalId: 'S2', permalink: 'ps2' })
  })

  it('stories sin ninguna en la ventana: done sin id', async () => {
    server.use(
      published('C10'),
      http.get(`${G}/1784/stories`, () => HttpResponse.json({ data: [{ id: 'S1', permalink: 'ps1', timestamp: at(-600) }] })),
    )
    expect(await ig.publish(target('story', [img]), ctx, { step: 'container', containerId: 'C10', polls: 0, startedAt: NOW }))
      .toEqual({ kind: 'done', externalId: null, permalink: null })
  })
})

describe('Instagram: errores', () => {
  it('un token vencido es un problema de la cuenta', async () => {
    server.use(http.post(`${G}/1784/media`, () => HttpResponse.json({ error: { message: 'Session expired', code: 190 } }, { status: 400 })))
    expect(await ig.publish(target('post', [img]), ctx, null)).toMatchObject({ kind: 'error', category: 'account' })
  })
})
