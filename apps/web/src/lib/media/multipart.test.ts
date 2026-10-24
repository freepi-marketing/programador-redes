import { describe, expect, it, vi } from 'vitest'
import { uploadParts, type PartTarget } from './multipart'

const file = new Blob(['abcdefghij']) // 10 bytes
const parts: PartTarget[] = [
  { partNumber: 1, url: 'u1' },
  { partNumber: 2, url: 'u2' },
  { partNumber: 3, url: 'u3' },
]
const noSleep = async () => {}

describe('uploadParts', () => {
  it('sube cada parte con su rebanada y devuelve los ETag en orden', async () => {
    const bodies: Record<string, string> = {}
    const put = vi.fn(async (url: string, body: Blob) => {
      bodies[url] = await body.text()
      return `"etag-${url}"`
    })
    const progress: number[] = []
    const result = await uploadParts(file, parts, 4, { put, sleep: noSleep, onProgress: (b) => progress.push(b) })
    expect(bodies).toEqual({ u1: 'abcd', u2: 'efgh', u3: 'ij' })
    expect(result).toEqual([
      { partNumber: 1, etag: '"etag-u1"' },
      { partNumber: 2, etag: '"etag-u2"' },
      { partNumber: 3, etag: '"etag-u3"' },
    ])
    expect(progress.at(-1)).toBe(10)
  })

  it('reintenta una parte que falla', async () => {
    let fails = 2
    const put = vi.fn(async (url: string) => {
      if (url === 'u2' && fails-- > 0) throw new Error('red')
      return `"ok-${url}"`
    })
    const result = await uploadParts(file, parts, 4, { put, sleep: noSleep })
    expect(result[1]).toEqual({ partNumber: 2, etag: '"ok-u2"' })
    expect(put).toHaveBeenCalledTimes(5)
  })

  it('se rinde después de 3 reintentos', async () => {
    const put = vi.fn(async (url: string) => {
      if (url === 'u3') throw new Error('red')
      return '"ok"'
    })
    await expect(uploadParts(file, parts, 4, { put, sleep: noSleep })).rejects.toThrow('red')
  })
})
