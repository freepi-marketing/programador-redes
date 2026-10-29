import { describe, expect, it } from 'vitest'
import { readTikTokOptions, validateTikTok } from '../../src/tiktok/rules'
import type { MediaMeta, TargetDraft } from '../../src/types'

const img = (o: Partial<MediaMeta> = {}): MediaMeta => ({ kind: 'image', mime: 'image/jpeg', width: 1080, height: 1920, durationSec: null, sizeBytes: 1000, videoCodec: null, ...o })
const vid = (o: Partial<MediaMeta> = {}): MediaMeta => ({ kind: 'video', mime: 'video/mp4', width: 1080, height: 1920, durationSec: 30, sizeBytes: 1000, videoCodec: 'h264', ...o })
const draft = (format: TargetDraft['format'], media: MediaMeta[], caption = 'Hola'): TargetDraft => ({ format, caption, options: {}, media })
const codes = (d: TargetDraft) => validateTikTok(d).map((i) => `${i.severity}:${i.code}`)

describe('validateTikTok', () => {
  it('video vertical válido no tiene avisos', () => {
    expect(codes(draft('video', [vid()]))).toEqual([])
  })
  it('video: uno solo, 3 s a 10 min, aviso si no es 9:16', () => {
    expect(codes(draft('video', [vid(), vid()]))).toContain('error:media_count')
    expect(codes(draft('video', [vid({ durationSec: 2 })]))).toContain('error:video_duration')
    expect(codes(draft('video', [vid({ durationSec: 601 })]))).toContain('error:video_duration')
    expect(codes(draft('video', [vid({ width: 1080, height: 1080 })]))).toContain('warning:ratio')
    expect(codes(draft('video', [vid({ mime: 'video/x-msvideo' })]))).toContain('error:video_mime')
  })
  it('fotos: 1 a 35 imágenes, sin videos, hasta 20 MB', () => {
    expect(codes(draft('photo_carousel', [img(), img()]))).toEqual([])
    expect(codes(draft('photo_carousel', []))).toContain('error:media_count')
    expect(codes(draft('photo_carousel', Array.from({ length: 36 }, () => img())))).toContain('error:media_count')
    expect(codes(draft('photo_carousel', [img(), vid()]))).toContain('error:media_kind')
    expect(codes(draft('photo_carousel', [img({ sizeBytes: 21 * 1024 * 1024 })]))).toContain('error:image_size')
  })
  it('límite de texto: 2,200 en video y 4,000 en fotos', () => {
    expect(codes(draft('video', [vid()], 'a'.repeat(2201)))).toContain('error:caption_length')
    expect(codes(draft('photo_carousel', [img()], 'a'.repeat(2201)))).toEqual([])
    expect(codes(draft('photo_carousel', [img()], 'a'.repeat(4001)))).toContain('error:caption_length')
  })
  it('formato que TikTok no publica', () => {
    expect(codes(draft('reel', [vid()]))).toEqual(['error:format'])
  })
})

describe('readTikTokOptions', () => {
  it('usa los valores por defecto y descarta lo inválido', () => {
    expect(readTikTokOptions({})).toEqual({ privacy: 'PUBLIC_TO_EVERYONE', allowComment: true, allowDuet: true, allowStitch: true })
    expect(readTikTokOptions({ tiktok: { privacy: 'SELF_ONLY', allowComment: false, allowDuet: 'x' } })).toEqual({ privacy: 'SELF_ONLY', allowComment: false, allowDuet: true, allowStitch: true })
    expect(readTikTokOptions({ tiktok: { privacy: 'OTRA' } }).privacy).toBe('PUBLIC_TO_EVERYONE')
  })
})
