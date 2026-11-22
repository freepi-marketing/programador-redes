import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { importMediaFromUrl, isPrivateAddress, shareToDirectUrl } from './import-url'

describe('shareToDirectUrl', () => {
  it('convierte enlaces de Drive y Dropbox a descarga directa', () => {
    expect(shareToDirectUrl('https://drive.google.com/file/d/ABC123/view?usp=sharing')).toBe('https://drive.usercontent.google.com/download?id=ABC123&export=download&confirm=t')
    expect(shareToDirectUrl('https://drive.google.com/open?id=ABC123')).toBe('https://drive.usercontent.google.com/download?id=ABC123&export=download&confirm=t')
    expect(shareToDirectUrl('https://www.dropbox.com/s/xyz/video.mp4?dl=0')).toBe('https://www.dropbox.com/s/xyz/video.mp4?dl=1')
    expect(shareToDirectUrl('https://www.dropbox.com/scl/fi/abc/v.mp4?rlkey=k&dl=0')).toBe('https://www.dropbox.com/scl/fi/abc/v.mp4?rlkey=k&dl=1')
    expect(shareToDirectUrl('https://cdn.example.com/a.jpg')).toBe('https://cdn.example.com/a.jpg')
    // Un dominio que solo termina parecido no es Dropbox.
    expect(shareToDirectUrl('https://notdropbox.com/a.jpg?dl=0')).toBe('https://notdropbox.com/a.jpg?dl=0')
  })
})

describe('isPrivateAddress', () => {
  it('detecta direcciones internas', () => {
    for (const ip of [
      '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '255.255.255.255',
      '::', '::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fe80::1%eth0', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '64:ff9b::a00:1', '2002:c0a8:101::1',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
    for (const ip of ['8.8.8.8', '142.250.72.14', '172.32.0.1', '100.128.0.1', '2607:f8b0:4005:80b::200e', '::ffff:8.8.8.8']) {
      expect(isPrivateAddress(ip), ip).toBe(false)
    }
  })

  it('trata como interno lo que no es una IP', () => {
    expect(isPrivateAddress('no-es-ip')).toBe(true)
  })
})

function fakeStorage() {
  return {
    startMultipart: vi.fn(async () => 'UP1'),
    uploadPart: vi.fn(async (...args: [key: string, uploadId: string, partNumber: number, body: Uint8Array]) => ({ partNumber: args[2], etag: `e${args[2]}` })),
    completeMultipart: vi.fn(async () => undefined),
    abortMultipart: vi.fn(async () => undefined),
    head: vi.fn(async () => ({ size: 5, contentType: 'image/jpeg' })),
    remove: vi.fn(async () => undefined),
  }
}
const fakeService = (error: unknown = null) => {
  const insert = vi.fn(async () => ({ error }))
  return { db: { from: () => ({ insert }) } as unknown as Db, insert }
}
const publicDns = async () => [{ address: '93.184.216.34', family: 4 }]
const bodyOf = (...chunks: number[][]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const chunk of chunks) c.enqueue(new Uint8Array(chunk))
      c.close()
    },
  })

describe('importMediaFromUrl', () => {
  it('descarga, sube y registra el archivo', async () => {
    const storage = fakeStorage()
    const service = fakeService()
    const fetchImpl = vi.fn(async () => new Response(bodyOf([1, 2, 3, 4, 5]), { status: 200, headers: { 'content-type': 'image/jpeg', 'content-disposition': 'attachment; filename="Foto Drop.JPG"' } }))
    const result = await importMediaFromUrl(
      { storage, service: service.db, fetchImpl, resolve: publicDns },
      { brandId: 'b1', url: 'https://cdn.example.com/x' },
    )
    expect(result).toMatchObject({ ok: true, kind: 'image', name: 'foto-drop.jpg', sizeBytes: 5 })
    expect(fetchImpl).toHaveBeenCalledWith('https://cdn.example.com/x', expect.objectContaining({ redirect: 'manual' }))
    expect(storage.startMultipart).toHaveBeenCalledWith(expect.stringMatching(/^b1\/[0-9a-f-]{36}\/foto-drop\.jpg$/), 'image/jpeg')
    expect(storage.completeMultipart).toHaveBeenCalledOnce()
    expect(service.insert).toHaveBeenCalledWith(expect.objectContaining({ brand_id: 'b1', kind: 'image', mime: 'image/jpeg', size_bytes: 5, upload_id: null }))
  })

  it('parte el archivo en partes del mismo tamaño (salvo la última)', async () => {
    const storage = fakeStorage()
    storage.head.mockResolvedValue({ size: 10, contentType: 'video/mp4' })
    const fetchImpl = vi.fn(async () => new Response(bodyOf([1, 2, 3], [4, 5, 6], [7], [8, 9, 10]), { status: 200, headers: { 'content-type': 'video/mp4' } }))
    const result = await importMediaFromUrl(
      { storage, service: fakeService().db, fetchImpl, resolve: publicDns, partSize: 4 },
      { brandId: 'b1', url: 'https://cdn.example.com/clip.mp4' },
    )
    expect(result).toMatchObject({ ok: true, kind: 'video', name: 'clip.mp4', sizeBytes: 10 })
    expect(storage.uploadPart.mock.calls.map((c) => [c[2], Array.from(c[3])])).toEqual([
      [1, [1, 2, 3, 4]],
      [2, [5, 6, 7, 8]],
      [3, [9, 10]],
    ])
    expect(storage.completeMultipart).toHaveBeenCalledWith(expect.any(String), 'UP1', [
      { partNumber: 1, etag: 'e1' }, { partNumber: 2, etag: 'e2' }, { partNumber: 3, etag: 'e3' },
    ])
  })

  it('usa la extensión cuando el servidor no dice el tipo, y agrega la extensión si falta', async () => {
    const storage = fakeStorage()
    const service = fakeService()
    const octet = vi.fn(async () => new Response(bodyOf([1]), { status: 200, headers: { 'content-type': 'application/octet-stream' } }))
    expect(await importMediaFromUrl({ storage, service: service.db, fetchImpl: octet, resolve: publicDns }, { brandId: 'b1', url: 'https://cdn.example.com/a/Toma%201.MOV' }))
      .toMatchObject({ ok: true, kind: 'video', name: 'toma-1.mov' })
    expect(service.insert).toHaveBeenLastCalledWith(expect.objectContaining({ mime: 'video/quicktime' }))

    const noExt = vi.fn(async () => new Response(bodyOf([1]), { status: 200, headers: { 'content-type': 'image/png' } }))
    expect(await importMediaFromUrl({ storage, service: service.db, fetchImpl: noExt, resolve: publicDns }, { brandId: 'b1', url: 'https://cdn.example.com/imagen' }))
      .toMatchObject({ ok: true, kind: 'image', name: 'imagen.png' })
  })

  it('no confía en la extensión si el servidor declara otro tipo', async () => {
    const storage = fakeStorage()
    const fetchImpl = vi.fn(async () => new Response(bodyOf([1]), { status: 200, headers: { 'content-type': 'image/webp' } }))
    expect(await importMediaFromUrl({ storage, service: fakeService().db, fetchImpl, resolve: publicDns }, { brandId: 'b1', url: 'https://cdn.example.com/a.jpg' }))
      .toEqual({ ok: false, error: 'Formato no soportado. Usa JPG, PNG, MP4 o MOV.' })
    expect(storage.startMultipart).not.toHaveBeenCalled()
  })

  it('rechaza http, direcciones internas y redirecciones hacia ellas', async () => {
    const deps = { storage: fakeStorage(), service: fakeService().db, resolve: async () => [{ address: '10.0.0.5', family: 4 }], fetchImpl: vi.fn() }
    expect(await importMediaFromUrl(deps, { brandId: 'b1', url: 'http://cdn.example.com/a.jpg' })).toEqual({ ok: false, error: 'El enlace debe empezar con https://.' })
    expect(await importMediaFromUrl(deps, { brandId: 'b1', url: 'https://interno.example.com/a.jpg' })).toEqual({ ok: false, error: 'Ese enlace apunta a una dirección interna; no se puede usar.' })
    expect(await importMediaFromUrl({ ...deps, resolve: publicDns }, { brandId: 'b1', url: 'https://[::ffff:127.0.0.1]/a.jpg' })).toEqual({ ok: false, error: 'Ese enlace apunta a una dirección interna; no se puede usar.' })
    expect(await importMediaFromUrl({ ...deps, resolve: publicDns }, { brandId: 'b1', url: 'https://user:pw@cdn.example.com/a.jpg' })).toEqual({ ok: false, error: 'El enlace no puede llevar usuario ni contraseña.' })
    expect(await importMediaFromUrl({ ...deps, resolve: async () => { throw new Error('ENOTFOUND') } }, { brandId: 'b1', url: 'https://nada.example.com/a.jpg' })).toEqual({ ok: false, error: 'No se encontró el servidor de ese enlace.' })
    expect(deps.fetchImpl).not.toHaveBeenCalled()

    const redirecting = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/latest' } }))
    expect(await importMediaFromUrl({ ...deps, resolve: publicDns, fetchImpl: redirecting }, { brandId: 'b1', url: 'https://cdn.example.com/a.jpg' }))
      .toEqual({ ok: false, error: 'Ese enlace apunta a una dirección interna; no se puede usar.' })
    expect(redirecting).toHaveBeenCalledOnce()

    const toHttp = vi.fn(async () => new Response(null, { status: 301, headers: { location: 'http://cdn.example.com/a.jpg' } }))
    expect(await importMediaFromUrl({ ...deps, resolve: publicDns, fetchImpl: toHttp }, { brandId: 'b1', url: 'https://cdn.example.com/a.jpg' }))
      .toEqual({ ok: false, error: 'El enlace debe empezar con https://.' })
  })

  it('revisa cada salto de una redirección y se rinde después de 5', async () => {
    const resolve = vi.fn(async (host: string) => [{ address: host === 'cdn2.example.com' ? '93.184.216.35' : '93.184.216.34', family: 4 }])
    const storage = fakeStorage()
    storage.head.mockResolvedValue({ size: 1, contentType: 'image/png' })
    const follow = vi.fn(async (url: string) =>
      url.includes('cdn2')
        ? new Response(bodyOf([1]), { status: 200, headers: { 'content-type': 'image/png' } })
        : new Response(null, { status: 302, headers: { location: '//cdn2.example.com/final.png' } }))
    expect(await importMediaFromUrl({ storage, service: fakeService().db, fetchImpl: follow, resolve }, { brandId: 'b1', url: 'https://cdn.example.com/a' }))
      .toMatchObject({ ok: true, name: 'final.png' })
    expect(resolve.mock.calls.map((c) => c[0])).toEqual(['cdn.example.com', 'cdn2.example.com'])

    const loop = vi.fn(async () => new Response(null, { status: 302, headers: { location: '/otra-vez' } }))
    expect(await importMediaFromUrl({ storage: fakeStorage(), service: fakeService().db, fetchImpl: loop, resolve: publicDns }, { brandId: 'b1', url: 'https://cdn.example.com/a' }))
      .toEqual({ ok: false, error: 'El enlace redirige demasiadas veces.' })
    expect(loop).toHaveBeenCalledTimes(6)
  })

  it('explica cuando Drive devuelve una página en lugar del archivo', async () => {
    const fetchImpl = vi.fn(async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }))
    expect(await importMediaFromUrl({ storage: fakeStorage(), service: fakeService().db, fetchImpl, resolve: publicDns }, { brandId: 'b1', url: 'https://drive.google.com/file/d/A/view' }))
      .toEqual({ ok: false, error: 'El enlace no lleva directo al archivo. Si es de Drive, compártelo como "Cualquier persona con el enlace".' })
    expect(fetchImpl).toHaveBeenCalledWith('https://drive.usercontent.google.com/download?id=A&export=download&confirm=t', expect.anything())
  })

  it('avisa si el enlace no responde bien', async () => {
    const fetchImpl = vi.fn(async () => new Response('no', { status: 403 }))
    expect(await importMediaFromUrl({ storage: fakeStorage(), service: fakeService().db, fetchImpl, resolve: publicDns }, { brandId: 'b1', url: 'https://cdn.example.com/a.jpg' }))
      .toEqual({ ok: false, error: 'El enlace respondió 403; revisa que sea público.' })
  })

  it('aborta si el archivo es demasiado grande', async () => {
    const storage = fakeStorage()
    const fetchImpl = vi.fn(async () => new Response(bodyOf([1, 2, 3]), { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(400 * 1024 ** 2) } }))
    expect(await importMediaFromUrl({ storage, service: fakeService().db, fetchImpl, resolve: publicDns }, { brandId: 'b1', url: 'https://cdn.example.com/v.mp4' }))
      .toEqual({ ok: false, error: 'El archivo pesa más de 300 MB; súbelo desde el panel.' })
    expect(storage.startMultipart).not.toHaveBeenCalled()
  })

  it('cancela la subida si el archivo crece de más mientras baja', async () => {
    const storage = fakeStorage()
    const fetchImpl = vi.fn(async () => new Response(bodyOf([1, 2, 3], [4, 5, 6]), { status: 200, headers: { 'content-type': 'video/mp4' } }))
    expect(await importMediaFromUrl({ storage, service: fakeService().db, fetchImpl, resolve: publicDns, partSize: 2, maxBytes: 4 }, { brandId: 'b1', url: 'https://cdn.example.com/v.mp4' }))
      .toEqual({ ok: false, error: 'El archivo pesa más de 300 MB; súbelo desde el panel.' })
    expect(storage.abortMultipart).toHaveBeenCalledWith(expect.any(String), 'UP1')
    expect(storage.completeMultipart).not.toHaveBeenCalled()
  })

  it('rechaza un archivo vacío', async () => {
    const storage = fakeStorage()
    const fetchImpl = vi.fn(async () => new Response(bodyOf(), { status: 200, headers: { 'content-type': 'image/png' } }))
    expect(await importMediaFromUrl({ storage, service: fakeService().db, fetchImpl, resolve: publicDns }, { brandId: 'b1', url: 'https://cdn.example.com/a.png' }))
      .toEqual({ ok: false, error: 'El archivo está vacío.' })
    expect(storage.abortMultipart).toHaveBeenCalledOnce()
  })

  it('borra el objeto si no se pudo registrar', async () => {
    const storage = fakeStorage()
    const fetchImpl = vi.fn(async () => new Response(bodyOf([1, 2, 3, 4, 5]), { status: 200, headers: { 'content-type': 'image/jpeg' } }))
    expect(await importMediaFromUrl({ storage, service: fakeService({ message: 'boom' }).db, fetchImpl, resolve: publicDns }, { brandId: 'b1', url: 'https://cdn.example.com/a.jpg' }))
      .toEqual({ ok: false, error: 'No se pudo registrar el archivo.' })
    expect(storage.remove).toHaveBeenCalledOnce()
    expect(storage.abortMultipart).not.toHaveBeenCalled()
  })

  it('responde con un mensaje claro si la descarga tarda demasiado', async () => {
    const fetchImpl = vi.fn(async () => { throw new DOMException('timeout', 'TimeoutError') })
    expect(await importMediaFromUrl({ storage: fakeStorage(), service: fakeService().db, fetchImpl, resolve: publicDns }, { brandId: 'b1', url: 'https://cdn.example.com/a.jpg' }))
      .toEqual({ ok: false, error: 'La descarga tardó demasiado; súbelo desde el panel.' })
  })
})
