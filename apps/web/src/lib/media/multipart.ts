export interface PartTarget {
  partNumber: number
  url: string
}

export interface UploadedPart {
  partNumber: number
  etag: string
}

export type PutPart = (url: string, body: Blob) => Promise<string>

interface UploadOptions {
  put: PutPart
  concurrency?: number
  retries?: number
  onProgress?: (uploadedBytes: number) => void
  sleep?: (ms: number) => Promise<void>
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Sube las partes de `file` a sus URLs firmadas (varias a la vez), reintentando cada parte con espera creciente. */
export async function uploadParts(file: Blob, parts: PartTarget[], partSize: number, opts: UploadOptions): Promise<UploadedPart[]> {
  const concurrency = opts.concurrency ?? 3
  const retries = opts.retries ?? 3
  const sleep = opts.sleep ?? wait
  const done: UploadedPart[] = []
  let uploaded = 0
  let next = 0

  async function runQueue() {
    while (next < parts.length) {
      const part = parts[next++]
      const start = (part.partNumber - 1) * partSize
      const body = file.slice(start, start + partSize)
      for (let attempt = 0; ; attempt++) {
        try {
          done.push({ partNumber: part.partNumber, etag: await opts.put(part.url, body) })
          uploaded += body.size
          opts.onProgress?.(uploaded)
          break
        } catch (err) {
          if (attempt >= retries) throw err
          await sleep(1000 * 2 ** attempt)
        }
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, parts.length) }, runQueue))
  return done.sort((a, b) => a.partNumber - b.partNumber)
}

/** PUT de una parte a R2. El ETag solo es legible si el bucket lo expone en CORS (`ExposeHeaders: ETag`). */
export async function putPart(url: string, body: Blob): Promise<string> {
  const res = await fetch(url, { method: 'PUT', body })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const etag = res.headers.get('ETag')
  if (!etag) throw new Error('R2 no devolvió el ETag: revisa ExposeHeaders en el CORS del bucket.')
  return etag
}
