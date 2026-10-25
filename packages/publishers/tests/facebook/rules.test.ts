import { describe, expect, it } from 'vitest'
import type { MediaMeta, TargetDraft } from '../../src/types'
import { validateFacebook } from '../../src/facebook/rules'

const MB = 1024 * 1024
const img = (size = MB): MediaMeta => ({ kind: 'image', mime: 'image/jpeg', width: 1080, height: 1350, durationSec: null, sizeBytes: size, videoCodec: null })
const vid = (sec = 30, w = 1080, h = 1920): MediaMeta => ({ kind: 'video', mime: 'video/mp4', width: w, height: h, durationSec: sec, sizeBytes: 10 * MB, videoCodec: 'h264' })
const draft = (format: TargetDraft['format'], media: MediaMeta[], caption = 'Hola'): TargetDraft => ({ format, caption, options: {}, media })
const codes = (t: TargetDraft) => validateFacebook(t).map((i) => `${i.severity}:${i.code}`)

describe('validateFacebook', () => {
  it('acepta texto solo, una foto o hasta 10 fotos', () => {
    expect(codes(draft('post', []))).toEqual([])
    expect(codes(draft('post', [img()]))).toEqual([])
    expect(codes(draft('post', Array.from({ length: 10 }, () => img())))).toEqual([])
    expect(codes(draft('post', Array.from({ length: 11 }, () => img())))).toContain('error:media_count')
  })
  it('una publicación vacía no se puede', () => expect(codes(draft('post', [], ' '))).toContain('error:empty'))
  it('los videos van como video o reel', () => expect(codes(draft('post', [vid()]))).toContain('error:media_kind'))
  it('fotos de hasta 10 MB', () => expect(codes(draft('post', [img(11 * MB)]))).toContain('error:image_size'))
  it('un reel dura de 3 a 90 s y mide al menos 540×960', () => {
    expect(codes(draft('reel', [vid()]))).toEqual([])
    expect(codes(draft('reel', [vid(91)]))).toContain('error:video_duration')
    expect(codes(draft('reel', [vid(30, 360, 640)]))).toContain('error:video_resolution')
  })
  it('una story de video dura hasta 60 s', () => expect(codes(draft('story', [vid(61)]))).toContain('error:video_duration'))
  it('un video lleva exactamente un video', () => expect(codes(draft('video', [img()]))).toContain('error:media_count'))
  it('no publica formatos que Facebook no tiene', () => expect(codes(draft('carousel', [img(), img()]))).toEqual(['error:format']))
})
