import { describe, expect, it } from 'vitest'
import type { MediaMeta, TargetDraft } from '../../src/types'
import { parseCollaborator, readCollaborators, readCover, validateInstagram } from '../../src/instagram/rules'

const MB = 1024 * 1024
const jpg = (w = 1080, h = 1350, size = 2 * MB): MediaMeta => ({ kind: 'image', mime: 'image/jpeg', width: w, height: h, durationSec: null, sizeBytes: size, videoCodec: null })
const mp4 = (sec = 30, w = 1080, h = 1920, size = 50 * MB, codec = 'h264'): MediaMeta => ({ kind: 'video', mime: 'video/mp4', width: w, height: h, durationSec: sec, sizeBytes: size, videoCodec: codec })
const draft = (format: TargetDraft['format'], media: MediaMeta[], caption = 'Hola'): TargetDraft => ({ format, caption, options: {}, media })
const codes = (t: TargetDraft) => validateInstagram(t).map((i) => `${i.severity}:${i.code}`)

describe('validateInstagram', () => {
  it('acepta un post JPG 4:5', () => expect(codes(draft('post', [jpg()]))).toEqual([]))
  it('rechaza imágenes que no son JPG', () => expect(codes(draft('post', [{ ...jpg(), mime: 'image/png' }]))).toContain('error:image_format'))
  it('rechaza imágenes de feed más altas que 3:4', () => expect(codes(draft('post', [jpg(1080, 1920)]))).toContain('error:image_ratio'))
  it('acepta un post JPG 3:4 (comprobado contra la API el 2026-10-26)', () => expect(codes(draft('post', [jpg(2160, 2880)]))).toEqual([]))
  it('rechaza un post 2:3, más alto que 3:4', () => expect(codes(draft('post', [jpg(1080, 1620)]))).toContain('error:image_ratio'))
  it('rechaza imágenes de más de 8 MB', () => expect(codes(draft('post', [jpg(1080, 1350, 9 * MB)]))).toContain('error:image_size'))
  it('un post lleva una imagen', () => {
    expect(codes(draft('post', [mp4()]))).toContain('error:media_kind')
    expect(codes(draft('post', [jpg(), jpg()]))).toContain('error:media_count')
  })
  it('un carrusel lleva de 2 a 10 elementos', () => {
    expect(codes(draft('carousel', [jpg()]))).toContain('error:media_count')
    expect(codes(draft('carousel', Array.from({ length: 11 }, () => jpg())))).toContain('error:media_count')
    expect(codes(draft('carousel', [jpg(), mp4(20, 1080, 1350)]))).toEqual([])
  })
  it('avisa si el carrusel mezcla proporciones', () => {
    expect(codes(draft('carousel', [jpg(1080, 1350), jpg(1080, 1080)]))).toContain('warning:carousel_ratio')
  })
  it('un reel dura de 3 s a 15 min, pesa hasta 300 MB y usa H.264 o HEVC', () => {
    expect(codes(draft('reel', [mp4()]))).toEqual([])
    expect(codes(draft('reel', [mp4(2)]))).toContain('error:video_duration')
    expect(codes(draft('reel', [mp4(901)]))).toContain('error:video_duration')
    expect(codes(draft('reel', [mp4(30, 1080, 1920, 301 * MB)]))).toContain('error:video_size')
    expect(codes(draft('reel', [mp4(30, 1080, 1920, MB, 'vp9')]))).toContain('error:video_codec')
  })
  it('recomienda reels 9:16', () => expect(codes(draft('reel', [mp4(30, 1080, 1080)]))).toEqual(['warning:ratio']))
  it('una story de video dura hasta 60 s y no lleva texto', () => {
    expect(codes(draft('story', [mp4(61)], ''))).toContain('error:video_duration')
    expect(codes(draft('story', [mp4(10)], 'texto'))).toContain('warning:story_caption')
  })
  it('limita texto, hashtags y menciones', () => {
    expect(codes(draft('post', [jpg()], 'a'.repeat(2201)))).toContain('error:caption_length')
    expect(codes(draft('post', [jpg()], Array.from({ length: 31 }, (_, i) => `#tag${i}`).join(' ')))).toContain('error:hashtags')
    expect(codes(draft('post', [jpg()], Array.from({ length: 21 }, (_, i) => `@user${i}`).join(' ')))).toContain('error:mentions')
  })
  it('no publica formatos que Instagram no tiene', () => expect(codes(draft('video', [mp4()]))).toEqual(['error:format']))
})

describe('colaboradores', () => {
  const withCollabs = (format: TargetDraft['format'], media: MediaMeta[], collaborators: unknown) => ({ ...draft(format, media), options: { instagram: { collaborators } } })
  it('limpia lo escrito a mano y rechaza usuarios inválidos', () => {
    expect(parseCollaborator(' @Ana.Luz_9 ')).toBe('ana.luz_9')
    expect(parseCollaborator('ana luz')).toBeNull()
    expect(parseCollaborator('@')).toBeNull()
    expect(parseCollaborator('a'.repeat(31))).toBeNull()
  })
  it('lee lo guardado sin repetidos ni basura', () => {
    expect(readCollaborators({ instagram: { collaborators: ['@Freeleads', 'freeleads', 3, 'mal usuario', 'freepi'] } })).toEqual(['freeleads', 'freepi'])
    expect(readCollaborators({})).toEqual([])
  })
  it('máximo 3 por publicación', () => {
    expect(codes(withCollabs('post', [jpg()], ['a', 'b', 'c']))).toEqual([])
    expect(codes(withCollabs('post', [jpg()], ['a', 'b', 'c', 'd']))).toContain('error:collaborators')
  })
  it('avisa que las stories no llevan colaboradores', () => {
    expect(codes({ ...withCollabs('story', [jpg(1080, 1920)], ['a']), caption: '' })).toEqual(['warning:story_collaborators'])
  })
})

describe('portada del reel', () => {
  it('lee cuadro o imagen y descarta lo inválido', () => {
    expect(readCover({ instagram: { cover: { kind: 'frame', offsetMs: 1500.4 } } })).toEqual({ kind: 'frame', offsetMs: 1500 })
    expect(readCover({ instagram: { cover: { kind: 'image', mediaId: 'm1' } } })).toEqual({ kind: 'image', mediaId: 'm1' })
    expect(readCover({ instagram: { cover: { kind: 'frame', offsetMs: -1 } } })).toBeNull()
    expect(readCover({ instagram: { cover: { kind: 'image' } } })).toBeNull()
    expect(readCover({})).toBeNull()
  })
  it('el cuadro no puede pasar del final del video', () => {
    const reel = (offsetMs: number) => ({ ...draft('reel', [mp4(30)]), options: { instagram: { cover: { kind: 'frame', offsetMs } } } })
    expect(codes(reel(29_000))).toEqual([])
    expect(codes(reel(31_000))).toContain('error:cover_offset')
  })
})
