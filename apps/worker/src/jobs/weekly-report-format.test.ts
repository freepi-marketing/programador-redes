import { describe, expect, it } from 'vitest'
import { cleanLink, dueWeek, formatReport, localMidnight, type BrandWeek } from './weekly-report-format'

// CDMX es UTC-6 todo el año.
const at = (local: string) => Date.parse(`${local}-06:00`)

describe('dueWeek', () => {
  it('el lunes a las 9:00 reporta la semana anterior', () => {
    expect(dueWeek(at('2026-11-09T09:00:00'))).toEqual({ start: '2026-11-02', end: '2026-11-08', prevStart: '2026-10-26', nextStart: '2026-11-09', key: 20261102 })
  })
  it('antes de las 9:00 del lunes no toca', () => {
    expect(dueWeek(at('2026-11-09T08:59:00'))).toBeNull()
  })
  it('si el worker estuvo caído, sale hasta el martes 8:59', () => {
    expect(dueWeek(at('2026-11-10T08:59:00'))?.key).toBe(20261102)
    expect(dueWeek(at('2026-11-10T09:00:00'))).toBeNull()
  })
  it('un domingo no envía nada (así un deploy no dispara un reporte viejo)', () => {
    expect(dueWeek(at('2026-11-08T20:00:00'))).toBeNull()
  })
  it('medianoche local en UTC', () => {
    expect(new Date(localMidnight('2026-11-09', 'America/Mexico_City')).toISOString()).toBe('2026-11-09T06:00:00.000Z')
  })
})

const base: BrandWeek = {
  brand: 'Freeleads',
  week: { start: '2026-11-02', end: '2026-11-08', prevStart: '2026-10-26', nextStart: '2026-11-09', key: 20261102 },
  published: { tiktok: 2, instagram: 3, facebook: 1 },
  failed: 0,
  views: 4820, prevViews: 3650,
  interactions: 212, prevInteractions: 230, saves: 18,
  followers: [{ network: 'facebook', total: 168, delta: 1 }, { network: 'instagram', total: 89, delta: 6 }],
  top: [{ network: 'instagram', caption: '¿quién contesta tus WhatsApp si te vas una semana? 👀\nmás texto', permalink: 'https://instagram.com/p/x', views: 1940, saves: 14 }],
  pautas: [{ name: 'Campaña noviembre', cost: 1145.74, budget: 2000 }],
  scheduledNext: 5, undatedDrafts: 2, lateInWeek: false, autoReplies: 0,
  statsUrl: 'https://planner/estadisticas?marca=1&periodo=7',
}

describe('formatReport', () => {
  it('arma el reporte completo', () => {
    const text = formatReport({ ...base, insight: 'los reels rindieron más.' })
    expect(text).toContain('📊 Freeleads · semana del 2 nov al 8 nov')
    expect(text).toContain('Publicado: 6 (Instagram 3, TikTok 2, Facebook 1) · 0 fallidas')
    expect(text).toContain('Vistas: 4,820 (↑ 32 % vs. la semana pasada)')
    expect(text).toContain('Interacciones: 212 (↓ 8 % vs. la semana pasada) · guardados: 18')
    expect(text).toContain('Instagram 89 (+6) · Facebook 168 (+1)')
    expect(text).toContain('1. "¿quién contesta tus WhatsApp si te vas una s…" (Instagram) · 1,940 vistas · 14 guardados')
    expect(text).toContain('Campaña noviembre · $1,146 de $2,000 (57 %)')
    expect(text).toContain('🗓️ Esta semana: 5 programadas · 2 borradores sin fecha')
    expect(text).toContain('💡 los reels rindieron más.')
  })
  it('sin publicaciones lo dice en una línea', () => {
    const text = formatReport({ ...base, published: {}, views: null, interactions: null, top: [], failed: 1 })
    expect(text).toContain('No hubo publicaciones esta semana.')
    expect(text).toContain('⚠️ 1 publicación no salió.')
    expect(text).not.toContain('Vistas')
  })
  it('un salto enorme muestra la cifra anterior en vez del porcentaje', () => {
    expect(formatReport({ ...base, views: 1363, prevViews: 5 })).toContain('Vistas: 1,363 (la semana pasada: 5)')
  })
  it('quita el rastreo de los links de TikTok', () => {
    expect(cleanLink('https://www.tiktok.com/@freepiio/video/77?utm_campaign=tt4d_open_api&utm_source=76')).toBe('https://www.tiktok.com/@freepiio/video/77')
  })
  it('sin semana anterior no compara', () => {
    expect(formatReport({ ...base, prevViews: 0 })).toContain('Vistas: 4,820\n')
  })

  it('cuenta respuestas automáticas', () => {
    expect(formatReport({ ...base, autoReplies: 7 })).toContain('🤖 7 respuestas automáticas')
    expect(formatReport({ ...base, autoReplies: 1 })).toContain('🤖 1 respuesta automática')
    expect(formatReport({ ...base, autoReplies: 0 })).not.toContain('automátic')
  })
})
