import { beforeEach, describe, expect, it } from 'vitest'
import { mockClient } from 'aws-sdk-client-mock'
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  HeadObjectCommand,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { createStorage } from '../src/r2'

const storage = createStorage({ accountId: 'acct', accessKeyId: 'AK', secretAccessKey: 'SK', bucket: 'medios' })
const s3 = mockClient(storage.client)

beforeEach(() => s3.reset())

describe('createStorage (R2)', () => {
  it('inicia una subida multiparte con el tipo de contenido', async () => {
    s3.on(CreateMultipartUploadCommand).resolves({ UploadId: 'UP1' })
    await expect(storage.startMultipart('b/a/video.mp4', 'video/mp4')).resolves.toBe('UP1')
    expect(s3.commandCalls(CreateMultipartUploadCommand)[0].args[0].input).toEqual({
      Bucket: 'medios', Key: 'b/a/video.mp4', ContentType: 'video/mp4',
    })
  })

  it('firma una URL de PUT por parte, en estilo de ruta y sin sumas de verificación', async () => {
    const parts = await storage.presignParts('b/a/video.mp4', 'UP1', 3)
    expect(parts.map((p) => p.partNumber)).toEqual([1, 2, 3])
    const url = new URL(parts[1].url)
    expect(url.origin + url.pathname).toBe('https://acct.r2.cloudflarestorage.com/medios/b/a/video.mp4')
    expect(url.searchParams.get('partNumber')).toBe('2')
    expect(url.searchParams.get('uploadId')).toBe('UP1')
    expect(url.searchParams.get('X-Amz-Expires')).toBe(String(6 * 3600))
    expect(parts[1].url).not.toMatch(/checksum/i)
  })

  it('cierra la subida con las partes en orden', async () => {
    s3.on(CompleteMultipartUploadCommand).resolves({})
    await storage.completeMultipart('k', 'UP1', [
      { partNumber: 2, etag: '"e2"' },
      { partNumber: 1, etag: '"e1"' },
    ])
    expect(s3.commandCalls(CompleteMultipartUploadCommand)[0].args[0].input.MultipartUpload).toEqual({
      Parts: [{ PartNumber: 1, ETag: '"e1"' }, { PartNumber: 2, ETag: '"e2"' }],
    })
  })

  it('sube una parte y devuelve su ETag', async () => {
    s3.on(UploadPartCommand).resolves({ ETag: '"e1"' })
    await expect(storage.uploadPart('b/a/v.mp4', 'UP1', 1, new Uint8Array([1, 2]))).resolves.toEqual({ partNumber: 1, etag: '"e1"' })
    expect(s3.commandCalls(UploadPartCommand)[0].args[0].input).toMatchObject({ Bucket: 'medios', Key: 'b/a/v.mp4', UploadId: 'UP1', PartNumber: 1 })
  })

  it('falla si R2 no devuelve ETag de la parte', async () => {
    s3.on(UploadPartCommand).resolves({})
    await expect(storage.uploadPart('k', 'UP1', 2, new Uint8Array([1]))).rejects.toThrow(/ETag/)
  })

  it('cancela una subida', async () => {
    s3.on(AbortMultipartUploadCommand).resolves({})
    await storage.abortMultipart('k', 'UP1')
    expect(s3.commandCalls(AbortMultipartUploadCommand)).toHaveLength(1)
  })

  it('head devuelve tamaño y tipo, o null si no existe', async () => {
    s3.on(HeadObjectCommand, { Key: 'existe' }).resolves({ ContentLength: 1234, ContentType: 'video/mp4' })
    s3.on(HeadObjectCommand, { Key: 'no-existe' }).rejects(
      Object.assign(new Error('NotFound'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } }),
    )
    await expect(storage.head('existe')).resolves.toEqual({ size: 1234, contentType: 'video/mp4' })
    await expect(storage.head('no-existe')).resolves.toBeNull()
  })

  it('firma URLs de lectura con vencimiento', async () => {
    const url = new URL(await storage.presignGet('thumbs/x.jpg', 600))
    expect(url.pathname).toBe('/medios/thumbs/x.jpg')
    expect(url.searchParams.get('X-Amz-Expires')).toBe('600')
  })

  it('firma URL de subida directa PUT con Content-Length firmado, estilo de ruta y sin sumas de verificación', async () => {
    const raw = await storage.presignPut('b/a/reel.mp4', 'video/mp4', 12_345, 900)
    const url = new URL(raw)
    expect(url.origin + url.pathname).toBe('https://acct.r2.cloudflarestorage.com/medios/b/a/reel.mp4')
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900')
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;host')
    expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy()
    expect(raw).not.toMatch(/checksum/i)
  })
})
