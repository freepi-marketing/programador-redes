import { describe, expect, it } from 'vitest'
import { MAX_UPLOAD_BYTES, safeFileName, validateUploadRequest } from './rules'

describe('validateUploadRequest', () => {
  it('acepta jpg, png, mp4 y mov con su tipo', () => {
    expect(validateUploadRequest('image/jpeg', 1000)).toEqual({ ok: true, kind: 'image' })
    expect(validateUploadRequest('image/png', 1000)).toEqual({ ok: true, kind: 'image' })
    expect(validateUploadRequest('video/mp4', 1000)).toEqual({ ok: true, kind: 'video' })
    expect(validateUploadRequest('video/quicktime', 1000)).toEqual({ ok: true, kind: 'video' })
  })
  it('rechaza formatos que las redes no aceptan', () => {
    expect(validateUploadRequest('image/webp', 1000)).toEqual({ ok: false, error: 'Formato no soportado. Usa JPG, PNG, MP4 o MOV.' })
  })
  it('rechaza archivos vacíos o de más de 1 GB', () => {
    expect(validateUploadRequest('video/mp4', 0).ok).toBe(false)
    expect(validateUploadRequest('video/mp4', MAX_UPLOAD_BYTES + 1)).toEqual({ ok: false, error: 'El archivo pesa más de 1 GB.' })
  })
})

describe('safeFileName', () => {
  it('quita acentos, espacios y caracteres raros, y conserva la extensión', () => {
    expect(safeFileName('Reel Campaña Ñandú (final).MP4')).toBe('reel-campana-nandu-final.mp4')
  })
  it('recorta nombres largos', () => {
    const name = safeFileName(`${'a'.repeat(200)}.jpg`)
    expect(name.length).toBeLessThanOrEqual(100)
    expect(name.endsWith('.jpg')).toBe(true)
  })
  it('usa un nombre por defecto si no queda nada', () => {
    expect(safeFileName('¿¿??.png')).toBe('archivo.png')
  })
})
