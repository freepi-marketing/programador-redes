import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export interface StorageConfig {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucket: string
}

export interface PartUrl {
  partNumber: number
  url: string
}

export interface UploadedPart {
  partNumber: number
  etag: string
}

function isNotFound(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } }
  return e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404
}

export function createStorage(cfg: StorageConfig) {
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    // Desde 2025 el SDK agrega sumas de verificación por defecto; en URLs firmadas rompen el PUT del navegador hacia R2.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  })
  const Bucket = cfg.bucket

  return {
    client,

    async startMultipart(key: string, contentType: string): Promise<string> {
      const res = await client.send(new CreateMultipartUploadCommand({ Bucket, Key: key, ContentType: contentType }))
      if (!res.UploadId) throw new Error('R2 no devolvió UploadId')
      return res.UploadId
    },

    presignParts(key: string, uploadId: string, count: number, expiresInSec = 6 * 3600): Promise<PartUrl[]> {
      return Promise.all(
        Array.from({ length: count }, async (_, i) => ({
          partNumber: i + 1,
          url: await getSignedUrl(
            client,
            new UploadPartCommand({ Bucket, Key: key, UploadId: uploadId, PartNumber: i + 1 }),
            { expiresIn: expiresInSec },
          ),
        })),
      )
    },

    /** Sube una parte desde el servidor (para importar por enlace). */
    async uploadPart(key: string, uploadId: string, partNumber: number, body: Uint8Array): Promise<UploadedPart> {
      const res = await client.send(
        new UploadPartCommand({ Bucket, Key: key, UploadId: uploadId, PartNumber: partNumber, Body: body, ContentLength: body.byteLength }),
      )
      if (!res.ETag) throw new Error('R2 no devolvió ETag')
      return { partNumber, etag: res.ETag }
    },

    async completeMultipart(key: string, uploadId: string, parts: UploadedPart[]): Promise<void> {
      const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber)
      await client.send(
        new CompleteMultipartUploadCommand({
          Bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: { Parts: sorted.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
        }),
      )
    },

    async abortMultipart(key: string, uploadId: string): Promise<void> {
      await client.send(new AbortMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId }))
    },

    async head(key: string): Promise<{ size: number; contentType: string | null } | null> {
      try {
        const res = await client.send(new HeadObjectCommand({ Bucket, Key: key }))
        return { size: res.ContentLength ?? 0, contentType: res.ContentType ?? null }
      } catch (err) {
        if (isNotFound(err)) return null
        throw err
      }
    },

    presignGet(key: string, expiresInSec = 3600): Promise<string> {
      return getSignedUrl(client, new GetObjectCommand({ Bucket, Key: key }), { expiresIn: expiresInSec })
    },

    presignPut(key: string, contentType: string, contentLength: number, expiresInSec = 900): Promise<string> {
      return getSignedUrl(
        client,
        new PutObjectCommand({ Bucket, Key: key, ContentType: contentType, ContentLength: contentLength }),
        { expiresIn: expiresInSec, signableHeaders: new Set(['content-length']) },
      )
    },

    async put(key: string, body: Uint8Array, contentType: string): Promise<void> {
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType }))
    },

    async remove(key: string): Promise<void> {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }))
    },
  }
}

export type Storage = ReturnType<typeof createStorage>
