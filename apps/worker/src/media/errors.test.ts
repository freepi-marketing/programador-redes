import { describe, expect, it } from 'vitest'
import { ContentError, describeProbeError, isContentError, KIND_MISMATCH, NO_VIDEO } from './errors'

const url = 'http://127.0.0.1:54321/storage/v1/object/sign/media/a/b/c.png?token=eyJabc.def'

describe('describeProbeError', () => {
  it('traduce el error de archivo sin imagen ni video', () => {
    expect(describeProbeError(new ContentError(NO_VIDEO))).toBe('El archivo no tiene imagen ni video.')
  })

  it('usa solo stderr y oculta las URLs', () => {
    const err = Object.assign(new Error(`Command failed: ffprobe -i ${url}`), {
      stderr: `${url}: Invalid data found when processing input\n`,
    })
    const out = describeProbeError(err)
    expect(out).toBe('No se pudo leer el archivo: [url] Invalid data found when processing input')
    expect(out).not.toContain('token=')
    expect(out).not.toContain('http')
  })

  it('recorta a 300 caracteres', () => {
    const err = Object.assign(new Error('x'), { stderr: 'a'.repeat(1000) })
    expect(describeProbeError(err)).toBe('No se pudo leer el archivo: ' + 'a'.repeat(300))
  })

  it('sin stderr no filtra el mensaje', () => {
    expect(describeProbeError(new Error(`Command failed: ffprobe ${url}`))).toBe('No se pudo leer el archivo.')
    expect(describeProbeError(Object.assign(new Error(url), { stderr: '  ' }))).toBe('No se pudo leer el archivo.')
    expect(describeProbeError('boom')).toBe('No se pudo leer el archivo.')
  })

  it('stderr como Buffer también funciona', () => {
    const err = Object.assign(new Error('x'), { stderr: Buffer.from(`fallo en ${url}`) })
    expect(describeProbeError(err)).toBe('No se pudo leer el archivo: fallo en [url]')
  })
})

describe('isContentError', () => {
  it('reconoce archivos que no se pueden leer', () => {
    expect(isContentError(new ContentError(KIND_MISMATCH))).toBe(true)
    expect(isContentError(Object.assign(new Error('Command failed'), { stderr: '[url]: Invalid data found when processing input' }))).toBe(true)
    expect(isContentError(Object.assign(new Error('Command failed'), { stderr: 'moov atom not found' }))).toBe(true)
  })
  it('trata como temporales los errores de red, R2 o base de datos', () => {
    expect(isContentError(new Error('fetch failed'))).toBe(false)
    expect(isContentError(Object.assign(new Error('Command failed'), { stderr: 'Connection timed out', killed: true }))).toBe(false)
  })
  it('describe el error de tipo con su mensaje', () => {
    expect(describeProbeError(new ContentError(KIND_MISMATCH))).toBe(KIND_MISMATCH)
  })
})
