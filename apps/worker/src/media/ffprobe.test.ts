import { describe, expect, it } from 'vitest'
import { KIND_MISMATCH } from './errors'
import { assertKindMatches, parseFfprobe } from './ffprobe'

describe('parseFfprobe', () => {
  it('lee medidas y duración de un video', () => {
    const json = {
      streams: [
        { codec_type: 'audio' },
        { codec_type: 'video', width: 1080, height: 1920 },
      ],
      format: { duration: '29.533000' },
    }
    expect(parseFfprobe(json)).toEqual({ width: 1080, height: 1920, durationSec: 29.533 })
  })

  it('intercambia ancho y alto si el video viene rotado (iPhone)', () => {
    const json = {
      streams: [{ codec_type: 'video', width: 1920, height: 1080, side_data_list: [{ side_data_type: 'Display Matrix', rotation: -90 }] }],
      format: { duration: '12.0' },
    }
    expect(parseFfprobe(json)).toEqual({ width: 1080, height: 1920, durationSec: 12 })
  })

  it('soporta la rotación en tags.rotate de ffmpeg viejos', () => {
    const json = { streams: [{ codec_type: 'video', width: 1920, height: 1080, tags: { rotate: '270' } }], format: {} }
    expect(parseFfprobe(json)).toEqual({ width: 1080, height: 1920, durationSec: null })
  })

  it('lee una imagen sin duración', () => {
    const json = { streams: [{ codec_type: 'video', width: 1080, height: 1350 }], format: { format_name: 'png_pipe' } }
    expect(parseFfprobe(json)).toEqual({ width: 1080, height: 1350, durationSec: null })
  })

  it('falla si no hay stream de imagen/video', () => {
    expect(() => parseFfprobe({ streams: [{ codec_type: 'audio' }], format: {} })).toThrow('El archivo no tiene imagen ni video.')
  })
})

describe('assertKindMatches', () => {
  it('acepta imágenes sin duración y videos con duración', () => {
    expect(() => assertKindMatches('image', { width: 1, height: 1, durationSec: null })).not.toThrow()
    expect(() => assertKindMatches('image', { width: 1, height: 1, durationSec: 0.04 })).not.toThrow()
    expect(() => assertKindMatches('video', { width: 1, height: 1, durationSec: 12 })).not.toThrow()
  })
  it('rechaza un "video" que no lo es y una "imagen" que es video', () => {
    expect(() => assertKindMatches('video', { width: 1, height: 1, durationSec: null })).toThrow(KIND_MISMATCH)
    expect(() => assertKindMatches('image', { width: 1, height: 1, durationSec: 30 })).toThrow(KIND_MISMATCH)
  })
})
