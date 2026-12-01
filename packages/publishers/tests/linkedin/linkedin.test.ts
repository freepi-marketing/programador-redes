import { describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { LinkedInError, type LinkedInClient } from '../../src/linkedin/api'
import { createLinkedInPublisher } from '../../src/linkedin/publisher'
import { linkedInText, validateLinkedIn } from '../../src/linkedin/rules'
import type { Checkpoint, MediaInput, MediaMeta, PublishResult, TargetDraft, TargetInput } from '../../src/types'
import { server, useMsw } from '../msw'

useMsw()
const MB = 1024 * 1024
const jpg: MediaMeta = { kind: 'image', mime: 'image/jpeg', width: 1080, height: 1080, durationSec: null, sizeBytes: MB, videoCodec: null }
const mp4: MediaMeta = { kind: 'video', mime: 'video/mp4', width: 1080, height: 1920, durationSec: 40, sizeBytes: 10, videoCodec: 'h264' }
const draft = (format: TargetDraft['format'], media: MediaMeta[], caption = 'Hola'): TargetDraft => ({ format, caption, options: {}, media })
const codes = (t: TargetDraft) => validateLinkedIn(t).map((i) => i.code)

describe('reglas de LinkedIn', () => {
  it('texto solo, imágenes y video', () => {
    expect(codes(draft('post', []))).toEqual([])
    expect(codes(draft('post', [], ' '))).toContain('empty')
    expect(codes(draft('post', Array.from({ length: 21 }, () => jpg)))).toContain('media_count')
    expect(codes(draft('post', [mp4]))).toContain('media_kind')
    expect(codes(draft('video', [mp4]))).toEqual([])
    expect(codes(draft('video', [{ ...mp4, durationSec: 2 }]))).toContain('video_duration')
    expect(codes(draft('post', [], 'x'.repeat(3001)))).toContain('caption_length')
  })
  it('escapa lo reservado y convierte hashtags', () => {
    expect(linkedInText('Hola (equipo) @ana #Freeleads y #1 # suelto')).toBe('Hola \\(equipo\\) \\@ana {hashtag|\\#|Freeleads} y {hashtag|\\#|1} \\# suelto')
    expect(linkedInText('a_b *c* ~d~ [e] <f> {g} |h| \\i')).toBe('a\\_b \\*c\\* \\~d\\~ \\[e\\] \\<f\\> \\{g\\} \\|h\\| \\\\i')
  })
})

const ctx = { accessToken: 'T', accountId: 'abc123', meta: {} }
const input = (format: TargetInput['format'], media: MediaInput[], caption = 'Hola #equipo'): TargetInput => ({ format, caption, options: {}, media })
const cp = (r: PublishResult) => (r.kind === 'pending' ? r.checkpoint : null) as Checkpoint
const fresh = (r: PublishResult): Checkpoint => {
  expect(r).toMatchObject({ kind: 'pending', commit: true })
  return { ...cp(r), fresh: true }
}

function fakeClient(over: Partial<LinkedInClient> = {}) {
  const calls: string[] = []
  const client: LinkedInClient = {
    initImage: vi.fn(async () => { calls.push('initImage'); return { uploadUrl: `https://up/img${calls.length}`, image: `urn:li:image:${calls.length}` } }),
    initVideo: vi.fn(async (_o: string, size: number) => { calls.push(`initVideo ${size}`); return { video: 'urn:li:video:V', uploadToken: 'tok', parts: [{ uploadUrl: 'https://up/p1', firstByte: 0, lastByte: 4 }, { uploadUrl: 'https://up/p2', firstByte: 5, lastByte: 9 }] } }),
    upload: vi.fn(async (url: string, bytes: Uint8Array, auth: boolean) => { calls.push(`upload ${url} ${bytes.length} ${auth}`); return `etag-${url.slice(-2)}` }),
    finalizeVideo: vi.fn(async (_v: string, _t: string, ids: string[]) => { calls.push(`finalize ${ids.join(',')}`) }),
    videoStatus: vi.fn(async () => 'AVAILABLE'),
    createPost: vi.fn(async (body: unknown) => { calls.push(`post ${JSON.stringify(body)}`); return 'urn:li:share:99' }),
    deletePost: vi.fn(async () => {}),
    ...over,
  }
  return { client, calls }
}

describe('publicador de LinkedIn', () => {
  it('solo texto: directo al punto sin retorno y devuelve el link', async () => {
    const { client, calls } = fakeClient()
    const li = createLinkedInPublisher({ makeClient: () => client })
    const r1 = await li.publish(input('post', []), ctx, null)
    expect(await li.publish(input('post', []), ctx, fresh(r1))).toEqual({ kind: 'done', externalId: 'urn:li:share:99', permalink: 'https://www.linkedin.com/feed/update/urn:li:share:99/' })
    const body = JSON.parse(calls[0]!.slice(5))
    expect(body).toMatchObject({ author: 'urn:li:person:abc123', commentary: 'Hola {hashtag|\\#|equipo}', visibility: 'PUBLIC', lifecycleState: 'PUBLISHED' })
    expect(body.content).toBeUndefined()
  })

  it('varias imágenes: una por paso y luego multiImage', async () => {
    server.use(http.get('https://r2/:name', () => new HttpResponse(new Uint8Array([1, 2, 3]))))
    const { client, calls } = fakeClient()
    const li = createLinkedInPublisher({ makeClient: () => client })
    const media: MediaInput[] = [{ ...jpg, url: 'https://r2/a.jpg' }, { ...jpg, url: 'https://r2/b.jpg' }]
    const r1 = await li.publish(input('post', media), ctx, null)
    const r2 = await li.publish(input('post', media), ctx, cp(r1))
    const r3 = await li.publish(input('post', media), ctx, cp(r2))
    await li.publish(input('post', media), ctx, fresh(r3))
    expect(calls.filter((c) => c.startsWith('upload')).every((c) => c.endsWith('3 true'))).toBe(true)
    expect(JSON.parse(calls.at(-1)!.slice(5)).content).toEqual({ multiImage: { images: [{ id: 'urn:li:image:1' }, { id: 'urn:li:image:3' }] } })
  })

  it('video: partes por rango, cierre con ETags, espera a que esté disponible', async () => {
    const ranges: string[] = []
    server.use(http.get('https://r2/v.mp4', ({ request }) => { ranges.push(request.headers.get('range') ?? ''); return new HttpResponse(new Uint8Array(5)) }))
    const statuses = ['PROCESSING', 'AVAILABLE']
    const { client, calls } = fakeClient({ videoStatus: vi.fn(async () => statuses.shift()!) })
    const li = createLinkedInPublisher({ makeClient: () => client })
    const t = input('video', [{ ...mp4, url: 'https://r2/v.mp4' }])
    let r = await li.publish(t, ctx, null)
    for (let i = 0; i < 6 && !(r.kind === 'pending' && r.commit); i++) r = await li.publish(t, ctx, cp(r))
    expect(ranges).toEqual(['bytes=0-4', 'bytes=5-9'])
    expect(calls).toContain('finalize etag-p1,etag-p2')
    expect(calls.filter((c) => c.startsWith('upload')).every((c) => c.endsWith('false'))).toBe(true)
    expect(await li.publish(t, ctx, fresh(r))).toMatchObject({ kind: 'done' })
    expect(JSON.parse(calls.at(-1)!.slice(5)).content).toEqual({ media: { id: 'urn:li:video:V' } })
  })

  it('en el punto sin retorno: rechazo claro no se publicó; sin respuesta o reinicio queda por revisar', async () => {
    const reject = createLinkedInPublisher({ makeClient: () => fakeClient({ createPost: vi.fn(async () => { throw new LinkedInError('LinkedIn respondió 422', 422) }) }).client })
    expect(await reject.publish(input('post', []), ctx, { step: 'committing', media: [], fresh: true })).toMatchObject({ kind: 'error', category: 'content', notApplied: true })
    const silent = createLinkedInPublisher({ makeClient: () => fakeClient({ createPost: vi.fn(async () => { throw new LinkedInError('Sin respuesta', null) }) }).client })
    expect(await silent.publish(input('post', []), ctx, { step: 'committing', media: [], fresh: true })).toMatchObject({ kind: 'error', category: 'uncertain' })
    const restarted = createLinkedInPublisher({ makeClient: () => fakeClient().client })
    expect(await restarted.publish(input('post', []), ctx, { step: 'committing', media: [] })).toMatchObject({ kind: 'error', category: 'uncertain' })
  })

  it('token rechazado antes de publicar pide reconectar', async () => {
    const li = createLinkedInPublisher({ makeClient: () => fakeClient({ initImage: vi.fn(async () => { throw new LinkedInError('401', 401) }) }).client })
    server.use(http.get('https://r2/:name', () => new HttpResponse(new Uint8Array([1]))))
    expect(await li.publish(input('post', [{ ...jpg, url: 'https://r2/a.jpg' }]), ctx, null)).toMatchObject({ kind: 'error', category: 'account' })
  })
})
