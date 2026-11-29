import { describe, expect, it } from 'vitest'
import { actionProblem, formatConfirmation } from './confirm-rules'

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

describe('formatConfirmation', () => {
  it('arma el resumen con fecha local, redes y la instrucción', () => {
    const text = formatConfirmation({
      action: 'schedule',
      confirmationId: 'c1',
      brand: 'Freepi',
      timezone: 'America/Mexico_City',
      whenLocal: '2030-03-01T10:00',
      caption: 'Hola mundo',
      title: 'Idea',
      networks: ['instagram @freepiio (post)', 'facebook Freepi (post)'],
      mediaCount: 2,
      warnings: '',
    })
    expect(text).toBe([
      'Programar · Freepi · "Idea"',
      'Cuándo: 2030-03-01 10:00 (America/Mexico_City)',
      'Redes: instagram @freepiio (post), facebook Freepi (post)',
      'Archivos: 2',
      'Texto: Hola mundo',
      'Queda aprobada al confirmar.',
      '',
      'Muestra este resumen a la persona tal cual. Solo si responde que sí, llama confirm con confirmation_id c1 (vence en 10 minutos).',
    ].join('\n'))
  })
  it('publicar ya, sin título, recorta el texto', () => {
    const text = formatConfirmation({
      action: 'publish_now', confirmationId: 'c2', brand: 'Freeby', timezone: 'America/Mexico_City',
      whenLocal: null, caption: 'a'.repeat(400), title: null, networks: ['instagram @freeby.mx (reel)'], mediaCount: 1, warnings: '',
    })
    expect(text.split('\n')[0]).toBe('Publicar ya · Freeby')
    expect(text).toContain('Cuándo: en unos 2 minutos')
    expect(text).toContain(`Texto: ${'a'.repeat(280)}…`)
  })
  it('desprogramar no dice que queda aprobada', () => {
    const text = formatConfirmation({
      action: 'unschedule', confirmationId: 'c3', brand: 'SEAL', timezone: 'America/Mexico_City',
      whenLocal: '2030-03-01T10:00', caption: 'x', title: null, networks: ['tiktok @seal (video)'], mediaCount: 1, warnings: '',
    })
    expect(text.split('\n')[0]).toBe('Desprogramar (vuelve a borrador) · SEAL')
    expect(text).not.toContain('Queda aprobada')
  })
})
