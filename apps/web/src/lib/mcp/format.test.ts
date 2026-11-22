import { describe, expect, it } from 'vitest'
import { agendaRange, formatAgenda, formatBrands, formatPost, type AgendaPost, type PostDetail } from './format'

const TZ = 'America/Mexico_City'

describe('agendaRange', () => {
  it('convierte días locales de la marca a UTC', () => {
    expect(agendaRange('2026-11-22', 1, TZ)).toEqual({
      fromIso: '2026-11-22T06:00:00.000Z',
      toIso: '2026-11-23T06:00:00.000Z',
      label: '2026-11-22',
    })
    expect(agendaRange('2026-11-22', 7, TZ).label).toBe('2026-11-22 al 2026-11-28')
  })
})

describe('formatBrands', () => {
  it('lista marcas con id, zona y cuentas', () => {
    const text = formatBrands([
      { id: 'b1', name: 'Freeby', timezone: TZ, accounts: [
        { network: 'instagram', display_name: '@freeby', status: 'active' },
        { network: 'facebook', display_name: 'Freeby', status: 'needs_reconnect' },
      ] },
      { id: 'b2', name: 'SEAL', timezone: TZ, accounts: [] },
    ])
    expect(text).toBe([
      'Freeby (id b1, zona America/Mexico_City)',
      '  · instagram @freeby: conectada',
      '  · facebook Freeby: por reconectar',
      'SEAL (id b2, zona America/Mexico_City)',
      '  · sin cuentas conectadas',
    ].join('\n'))
  })
  it('avisa si no hay marcas', () => {
    expect(formatBrands([])).toBe('No hay marcas visibles para tu cuenta.')
  })
})

const post: AgendaPost = {
  id: 'p1',
  brand: 'Freeby',
  timezone: TZ,
  title: null,
  caption: 'Nuevo drop de la colección de invierno, disponible desde hoy en todas las tiendas y en línea',
  scheduled_at: '2026-11-22T18:30:00.000Z',
  source: 'claude',
  targets: [
    { network: 'instagram', account: '@freeby', status: 'scheduled', format: 'reel', permalink: null, last_error: null },
    { network: 'tiktok', account: '@freeby', status: 'failed', format: 'video', permalink: null, last_error: 'Token vencido' },
  ],
}

describe('formatAgenda', () => {
  it('agrupa por día con hora local y estado por red', () => {
    expect(formatAgenda([post], '2026-11-22')).toBe([
      'Agenda 2026-11-22 (1 publicación)',
      '',
      '2026-11-22',
      '  12:30 · Freeby · Nuevo drop de la colección de invierno, disponible desde hoy en todas las tienda… · instagram: Programada, tiktok: Falló (Token vencido) · creada por Claude · id p1',
    ].join('\n'))
  })
  it('usa el título si existe', () => {
    expect(formatAgenda([{ ...post, title: 'Drop invierno', source: 'panel' }], '2026-11-22')).toContain('12:30 · Freeby · Drop invierno · instagram')
  })
  it('avisa si no hay nada', () => {
    expect(formatAgenda([], '2026-11-22 al 2026-11-28')).toBe('No hay publicaciones con fecha en 2026-11-22 al 2026-11-28.')
  })
})

describe('formatPost', () => {
  const detail: PostDetail = {
    id: 'p1', brand: 'Freeby', timezone: TZ, title: 'Drop invierno', caption: 'Texto completo', scheduled_at: '2026-11-22T18:30:00.000Z', source: 'panel',
    targets: [
      { network: 'instagram', account: '@freeby', status: 'published', format: 'reel', permalink: 'https://instagram.com/p/x', last_error: null, published_at: '2026-11-22T18:31:00.000Z',
        stats: { views: 12345, reach: 9000, likes: 410, comments: 12, shares: 30, saves: 55 } },
      { network: 'facebook', account: 'Freeby', status: 'published', format: 'reel', permalink: null, last_error: null, published_at: '2026-11-22T18:31:00.000Z', stats: null },
    ],
  }
  it('muestra datos, texto y números por red', () => {
    expect(formatPost(detail)).toBe([
      'Drop invierno · Freeby · id p1',
      'Fecha: 2026-11-22 12:30 (America/Mexico_City)',
      'Creada desde el panel',
      '',
      'Texto:',
      'Texto completo',
      '',
      'Redes:',
      '  · instagram @freeby (reel): Publicada el 2026-11-22 12:31 · https://instagram.com/p/x',
      '    vistas 12,345 · alcance 9,000 · me gusta 410 · comentarios 12 · compartidos 30 · guardados 55',
      '  · facebook Freeby (reel): Publicada el 2026-11-22 12:31',
      '    sin números todavía',
    ].join('\n'))
  })
  it('muestra — cuando la red no da el dato', () => {
    const tiktok = { ...detail, targets: [{ ...detail.targets[0], network: 'tiktok', stats: { views: 355, reach: null, likes: 12, comments: 0, shares: 0, saves: null } }] }
    expect(formatPost(tiktok)).toContain('vistas 355 · alcance — · me gusta 12 · comentarios 0 · compartidos 0 · guardados —')
  })
  it('borrador sin fecha', () => {
    expect(formatPost({ ...detail, scheduled_at: null, targets: [] })).toContain('Fecha: sin fecha (borrador)')
  })
})
