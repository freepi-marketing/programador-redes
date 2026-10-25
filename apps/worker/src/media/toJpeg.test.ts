import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { toJpeg } from './ffprobe'

const run = promisify(execFile)
const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

/** Primer píxel RGB de un JPG. */
async function firstPixel(jpeg: Buffer, dir: string): Promise<number[]> {
  const file = join(dir, 'out.jpg')
  writeFileSync(file, jpeg)
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
    encoding: 'buffer',
  })
  return [...stdout.subarray(0, 3)]
}

describe.skipIf(!hasFfmpeg)('toJpeg (ffmpeg real)', () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'tojpeg-'))
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  const png = async (name: string, filter: string) => {
    const file = join(dir, name)
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', filter, '-frames:v', '1', file])
    return file
  }

  it('un PNG transparente sale con fondo blanco, en yuvj420p', async () => {
    const file = await png('t.png', 'color=c=red@0.0:s=64x64,format=rgba')
    const jpeg = await toJpeg(file)
    expect(jpeg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]))
    for (const v of await firstPixel(jpeg, dir)) expect(v).toBeGreaterThanOrEqual(240)
    const out = join(dir, 'pix.jpg')
    writeFileSync(out, jpeg)
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', out])
    expect(stdout.trim()).toBe('yuvj420p')
  })

  it('un PNG opaco conserva su color', async () => {
    const [r, g, b] = await firstPixel(await toJpeg(await png('o.png', 'color=c=blue:s=64x64')), dir)
    expect(b).toBeGreaterThan(200)
    expect(r).toBeLessThan(40)
    expect(g).toBeLessThan(40)
  })

  it('si pasa del límite, baja la calidad', async () => {
    const file = await png('n.png', 'nullsrc=s=256x256,geq=random(1)*255:128:128')
    const best = await toJpeg(file, Number.MAX_SAFE_INTEGER)
    const reduced = await toJpeg(file, best.length - 1)
    expect(reduced.length).toBeLessThan(best.length)
  })
})
