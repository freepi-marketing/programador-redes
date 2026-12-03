import { describe, expect, it } from 'vitest'
import { agendaRange, formatAgenda, formatBrands, formatCampaigns, formatIssues, formatMedia, formatPautas, formatPending, formatPost, type AgendaPost, type PostDetail } from './format'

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
        { id: 'a1', network: 'instagram', display_name: '@freeby', status: 'active' },
        { id: 'a2', network: 'facebook', display_name: 'Freeby', status: 'needs_reconnect' },
      ] },
      { id: 'b2', name: 'SEAL', timezone: TZ, accounts: [] },
    ])
    expect(text).toBe([
      'Freeby (id b1, zona America/Mexico_City)',
      '  · instagram @freeby (cuenta a1): conectada',
      '  · facebook Freeby (cuenta a2): por reconectar',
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

describe('formatPending', () => {
  it('lista destinos por resolver y cuentas por reconectar', () => {
    expect(formatPending({
      targets: [{ postId: 'p1', brand: 'Freeby', timezone: TZ, title: null, caption: 'Promo', scheduled_at: '2026-11-22T18:30:00.000Z', network: 'tiktok', account: '@freeby', status: 'failed', last_error: 'Token vencido' }],
      accounts: [{ brand: 'SEAL', network: 'instagram', account: '@seal', status: 'needs_reconnect' }],
    })).toBe([
      'Pendientes (1)',
      '  · Freeby · Promo · tiktok @freeby: Falló (Token vencido) · 2026-11-22 12:30 · id p1',
      '',
      'Cuentas por reconectar (1)',
      '  · SEAL · instagram @seal',
    ].join('\n'))
  })
  it('sin pendientes', () => {
    expect(formatPending({ targets: [], accounts: [] })).toBe('No hay pendientes ni cuentas por reconectar.')
  })
  it('avisa cuando la lista se cortó', () => {
    const target = { postId: 'p1', brand: 'Freeby', timezone: TZ, title: 'Promo', caption: '', scheduled_at: null, network: 'tiktok', account: '@freeby', status: 'pending_approval' as const, last_error: null }
    const out = formatPending({ targets: [target], accounts: [], truncated: true })
    expect(out.split('\n').slice(-2)).toEqual(['', '(Se muestran solo los más recientes; revisa Pendientes en el panel para ver todo.)'])
    expect(formatPending({ targets: [target], accounts: [], truncated: false })).not.toContain('Se muestran solo')
  })
})

describe('formatPautas', () => {
  it('muestra estado, fechas, gasto y campañas de Meta', () => {
    expect(formatPautas([{
      id: 'pa1', brand: 'Freeleads', name: 'Buen Fin', platform: 'meta', startsOn: '2026-11-13', endsOn: '2026-11-30', budget: 5000,
      cost: 1234.5, currency: 'MXN', running: true,
      campaigns: [{ name: 'BF Leads', status: 'ACTIVE', running: true }],
    }], [])).toBe([
      'Pautas (1)',
      '  · Freeleads · Buen Fin (meta) · 2026-11-13 al 2026-11-30 · activa · gasto 1,234.50 MXN de 5,000.00 · id pa1',
      '    campaña "BF Leads": activa (ACTIVE)',
    ].join('\n'))
  })
  it('incluye campañas de Meta sueltas cuando se buscó por nombre', () => {
    expect(formatPautas([], [{ name: 'Retargeting', status: 'PAUSED', running: false }])).toBe([
      'No hay pautas que coincidan.',
      '',
      'Campañas de Meta que coinciden (1)',
      '  · "Retargeting": pausada (PAUSED)',
    ].join('\n'))
  })
})

describe('formatMedia', () => {
  it('lista archivos con id, tipo, tamaño y si están listos', () => {
    expect(formatMedia('Freeby', [
      { id: 'm1', name: 'drop.mp4', kind: 'video', ready: true, failed: false, width: 1080, height: 1920, durationSec: 12.4, sizeBytes: 12_400_000, createdAt: '2026-11-20T18:00:00.000Z' },
      { id: 'm2', name: 'foto.jpg', kind: 'image', ready: false, failed: false, width: 0, height: 0, durationSec: null, sizeBytes: 0, createdAt: '2026-11-21T18:00:00.000Z' },
    ])).toBe([
      'Biblioteca de Freeby (2 archivos)',
      '  · drop.mp4 · video 1080×1920, 12 s · 12.4 MB · id m1',
      '  · foto.jpg · imagen · procesando · id m2',
    ].join('\n'))
  })
})

describe('formatCampaigns', () => {
  it('lista campañas con fechas y estado', () => {
    expect(formatCampaigns([{ id: 'c1', brand: 'SEAL', name: 'Melbourne', objective: 'Leads', startsOn: '2026-11-01', endsOn: '2026-11-30', status: 'active' }]))
      .toBe('Campañas (1)\n  · SEAL · Melbourne · 2026-11-01 al 2026-11-30 · activa · Leads · id c1')
  })
})

describe('formatIssues', () => {
  it('agrupa avisos por cuenta y separa los que impiden programar', () => {
    expect(formatIssues({ a1: [{ severity: 'error', code: 'x', message: 'Falta archivo' }, { severity: 'warning', code: 'y', message: 'Texto largo' }] }, new Map([['a1', 'instagram @freeby']])))
      .toBe('Avisos:\n  · instagram @freeby: ✗ Falta archivo; ⚠ Texto largo\nLos marcados con ✗ hay que corregirlos antes de programar.')
    expect(formatIssues({ a1: [] }, new Map())).toBe('Sin avisos: listo para programar cuando quieras.')
  })
})

describe('emojis y portadas en conector', () => {
  it('no parte emojis UTF-16 al recortar a 80 caracteres (JSON siempre válido)', () => {
    const caption = 'a'.repeat(79) + '✈️🌍 texto extra largo'
    const out = formatAgenda([{
      id: 'p1', brand: 'SEAL', timezone: 'America/Mexico_City', title: null, caption,
      scheduled_at: '2026-11-29T18:00:00.000Z', source: 'panel', targets: [],
    }], '2026-11-29')
    // No debe contener surrogates huérfanos (\uD800-\uDFFF).
    expect(out).not.toMatch(/[\uD800-\uDFFF]/)
    expect(() => JSON.parse(JSON.stringify({ text: out }))).not.toThrow()
  })

  it('incluye la URL de portada en formatPost cuando post_stats tiene thumbnail_url', () => {
    const out = formatPost({
      id: 'p2', brand: 'SEAL', timezone: 'America/Mexico_City', title: 'Dublín', caption: 'Hola',
      scheduled_at: '2026-11-25T18:00:00.000Z', source: 'panel',
      targets: [{
        network: 'instagram', account: '@seal.internacional', status: 'published', format: 'reel',
        permalink: 'https://instagram.com/reel/abc', last_error: null, published_at: '2026-11-25T18:00:00.000Z',
        stats: { views: 100, reach: 80, likes: 10, comments: 2, shares: 1, saves: 3, thumbnail_url: 'https://cdn.example/thumb.jpg' },
      }],
    })
    expect(out).toContain('portada: https://cdn.example/thumb.jpg')
  })
})
