import { describe, expect, it } from 'vitest'
import { actionProblem, affectedStatuses, formatConfirmation, networkExtras } from './confirm-rules'

const t = (status: string, committed_at: string | null = null) => ({ status: status as never, committed_at })

describe('actionProblem', () => {
  it('sin redes no hay nada que hacer', () => {
    expect(actionProblem('schedule', [])).toBe('La publicación no tiene redes.')
  })
  it('programar: solo lo que no está programado', () => {
    expect(actionProblem('schedule', [t('draft')])).toBeNull()
    expect(actionProblem('schedule', [t('failed'), t('expired')])).toBeNull()
    expect(actionProblem('schedule', [t('scheduled')])).toBe('Ya está programada; usa prepare_reschedule para cambiar la fecha.')
    expect(actionProblem('schedule', [t('published')])).toBe('Ya está saliendo o salió; no se puede programar.')
    expect(actionProblem('schedule', [t('draft', '2030-01-01T00:00:00Z')])).toBe('Ya está saliendo o salió; no se puede programar.')
  })
  it('publicar ya: borrador o programada', () => {
    expect(actionProblem('publish_now', [t('scheduled')])).toBeNull()
    expect(actionProblem('publish_now', [t('publishing')])).toBe('Ya está saliendo o salió; no se puede programar.')
  })
  it('reprogramar: solo lo programado o por aprobar', () => {
    expect(actionProblem('reschedule', [t('pending_approval')])).toBeNull()
    expect(actionProblem('reschedule', [t('draft')])).toBe('No está programada; usa prepare_schedule.')
  })
  it('desprogramar', () => {
    expect(actionProblem('unschedule', [t('scheduled')])).toBeNull()
    expect(actionProblem('unschedule', [t('draft')])).toBe('No hay nada programado que quitar.')
    expect(actionProblem('unschedule', [t('publishing')])).toBe('Se está publicando en este momento; espera un minuto.')
    expect(actionProblem('unschedule', [t('scheduled', '2030-01-01T00:00:00Z')])).toBe('Ya pasó el punto sin retorno; no se puede desprogramar.')
  })
  it('aprobar', () => {
    expect(actionProblem('approve', [t('pending_approval')])).toBeNull()
    expect(actionProblem('approve', [t('scheduled')])).toBe('No hay nada por aprobar.')
  })
})

describe('networkExtras', () => {
  it('TikTok siempre dice su privacidad (por defecto, todos)', () => {
    expect(networkExtras('tiktok', {})).toEqual(['privacidad: Todos'])
    expect(networkExtras('tiktok', { tiktok: { privacy: 'SELF_ONLY' } })).toEqual(['privacidad: Solo yo'])
  })
  it('Instagram avisa si tiene portada elegida', () => {
    expect(networkExtras('instagram', { instagram: { cover: { kind: 'frame', offsetMs: 1200 } } })).toEqual(['portada elegida'])
    expect(networkExtras('instagram', { instagram: { cover: { kind: 'image', mediaId: 'm1' } } })).toEqual(['portada elegida'])
    expect(networkExtras('instagram', { instagram: { collaborators: ['ana'] } })).toEqual([])
  })
  it('otras redes no agregan nada', () => {
    expect(networkExtras('facebook', { tiktok: { privacy: 'SELF_ONLY' } })).toEqual([])
  })
})

describe('affectedStatuses', () => {
  it('desprogramar no toca lo publicado; aprobar solo lo por aprobar', () => {
    expect(affectedStatuses('unschedule')).toEqual(['pending_approval', 'scheduled', 'failed', 'expired', 'paused'])
    expect(affectedStatuses('approve')).toEqual(['pending_approval'])
    expect(affectedStatuses('schedule')).toBeNull()
  })
})

const net = (label: string, format: string, override = '', extra: string[] = []) => ({ label, format, override, extra })

describe('formatConfirmation', () => {
  it('arma el resumen con fecha local, una línea por red y la instrucción', () => {
    const text = formatConfirmation({
      action: 'schedule',
      confirmationId: 'c1',
      brand: 'Freepi',
      timezone: 'America/Mexico_City',
      whenLocal: '2030-03-01T10:00',
      caption: 'Hola mundo',
      title: 'Idea',
      networks: [
        net('instagram @freepiio', 'reel', '', ['portada elegida']),
        net('facebook Freepi', 'post', 'Texto solo para Facebook'),
        net('tiktok @freepi', 'video', '', ['privacidad: Solo yo']),
      ],
      mediaCount: 2,
      warnings: '',
    })
    expect(text).toBe([
      'Programar · Freepi · "Idea"',
      'Cuándo: 2030-03-01 10:00 (America/Mexico_City)',
      'Redes:',
      '  · instagram @freepiio (reel) · portada elegida',
      '  · facebook Freepi (post) · texto propio: Texto solo para Facebook',
      '  · tiktok @freepi (video) · privacidad: Solo yo',
      'Archivos: 2',
      'Texto: Hola mundo',
      'Queda aprobada al confirmar.',
      '',
      'Muestra este resumen a la persona tal cual. Solo si responde que sí, llama confirm con confirmation_id c1 (vence en 10 minutos).',
    ].join('\n'))
  })
  it('publicar ya, sin título, muestra el texto completo y los avisos', () => {
    const long = 'a'.repeat(400)
    const override = 'b'.repeat(600)
    const text = formatConfirmation({
      action: 'publish_now', confirmationId: 'c2', brand: 'Freeby', timezone: 'America/Mexico_City',
      whenLocal: null, caption: long, title: null, networks: [net('instagram @freeby.mx', 'reel', override)], mediaCount: 1,
      warnings: 'Avisos:\n  · instagram @freeby.mx: ⚠ Muchos hashtags',
    })
    expect(text.split('\n')[0]).toBe('Publicar ya · Freeby')
    expect(text).toContain('Cuándo: en unos 2 minutos')
    expect(text).toContain(`Texto: ${long}\n`)
    expect(text).not.toContain('…')
    expect(text).toContain(`texto propio: ${override}\n`)
    expect(text).toContain('Avisos:\n  · instagram @freeby.mx: ⚠ Muchos hashtags\nQueda aprobada al confirmar.')
  })
  it('desprogramar dice qué fecha deja de salir y no dice que queda aprobada', () => {
    const text = formatConfirmation({
      action: 'unschedule', confirmationId: 'c3', brand: 'SEAL', timezone: 'America/Mexico_City',
      whenLocal: '2030-03-01T10:00', caption: 'x', title: null, networks: [net('tiktok @seal', 'video', '', ['privacidad: Todos'])], mediaCount: 1, warnings: '',
    })
    expect(text.split('\n').slice(0, 4)).toEqual([
      'Desprogramar (vuelve a borrador) · SEAL',
      'Ya no sale el 2030-03-01 10:00 (America/Mexico_City); queda como borrador (la fecha se conserva como tentativa).',
      'Redes:',
      '  · tiktok @seal (video) · privacidad: Todos',
    ])
    expect(text).not.toContain('Cuándo:')
    expect(text).not.toContain('Queda aprobada')
  })
})
