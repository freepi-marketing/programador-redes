import { describe, expect, it, vi } from 'vitest'
import { NotionError } from './client'
import { importCalendar, summaryText, type SaveResult } from './import'
import type { NotionPage } from './mapping'

const tz = 'America/Mexico_City'
const now = new Date('2026-11-05T18:00:00.000Z')
const accounts = [
  { id: 'ig', network: 'instagram' as const, status: 'active' },
  { id: 'fb', network: 'facebook' as const, status: 'active' },
]

function piece(id: string, fecha: string | null, extra: { estado?: string; formato?: string; plataforma?: string[]; title?: string } = {}): NotionPage {
  return {
    id,
    properties: {
      Pieza: { title: [{ plain_text: extra.title ?? `Pieza ${id}` }] },
      Fecha: { date: fecha ? { start: fecha } : null },
      Estado: { select: { name: extra.estado ?? '⬜ Pendiente' } },
      Formato: { select: { name: extra.formato ?? '🎬 Reel' } },
      Plataforma: { multi_select: (extra.plataforma ?? ['📸 Instagram']).map((name) => ({ name })) },
    },
  }
}

function setup(pages: NotionPage[], result: SaveResult = 'created') {
  const client = {
    resolveDataSource: vi.fn(async () => 'ds'),
    queryPieces: vi.fn(async () => pages),
    pageCaption: vi.fn(async (id: string) => `caption ${id}`),
  }
  const save = vi.fn(async () => result)
  return { client, save, run: () => importCalendar({ client, databaseId: 'db', accounts, timezone: tz, now, save }) }
}

describe('importCalendar', () => {
  it('consulta desde ayer (el filtro exacto se aplica aquí) y guarda el borrador', async () => {
    const { client, save, run } = setup([piece('a', '2026-11-05')])
    const summary = await run()
    expect(client.resolveDataSource).toHaveBeenCalledWith('db')
    expect(client.queryPieces).toHaveBeenCalledWith('ds', '2026-11-04')
    expect(save).toHaveBeenCalledWith({
      pageId: 'a', title: 'Pieza a', caption: 'caption a', scheduledAt: '2026-11-05T16:00:00.000Z',
      targets: [{ social_account_id: 'ig', format: 'reel', options: {}, media_ids: [] }],
    })
    expect(summary).toMatchObject({ created: 1, updated: 0, omitted: 0 })
  })

  it('no trae lo pasado ni lo publicado, y estos no cuentan como omitidos', async () => {
    const { save, run } = setup([piece('viejo', '2026-11-04'), piece('pub', '2026-11-06', { estado: '📤 Publicado' })])
    const summary = await run()
    expect(save).not.toHaveBeenCalled()
    expect(summary).toMatchObject({ created: 0, updated: 0, omitted: 0 })
  })

  it('cuenta como omitidas las piezas sin fecha, sin leer su cuerpo', async () => {
    const { client, save, run } = setup([piece('x', null), piece('pub', null, { estado: '📤 Publicado' })])
    const summary = await run()
    expect(save).not.toHaveBeenCalled()
    expect(client.pageCaption).not.toHaveBeenCalled()
    expect(summary).toMatchObject({ omitted: 1, reasons: { sinFecha: 1 } })
  })

  it('sin cuentas que coincidan o sin formato, importa sin destinos', async () => {
    const { save, run } = setup([
      piece('tt', '2026-11-06', { plataforma: ['▶️ YouTube'] }),
      piece('raro', '2026-11-06', { formato: 'Podcast' }),
    ])
    await run()
    expect(save.mock.calls.map((c) => (c as unknown as [{ targets: unknown[] }])[0].targets)).toEqual([[], []])
  })

  it.each([
    ['updated', { updated: 1 }],
    ['unchanged', { omitted: 1, reasons: { sinCambios: 1 } }],
    ['edited', { omitted: 1, reasons: { editadas: 1 } }],
    ['not_draft', { omitted: 1, reasons: { noBorrador: 1 } }],
  ] as const)('el resultado %s se cuenta', async (result, expected) => {
    const { run } = setup([piece('a', '2026-11-06')], result)
    expect(await run()).toMatchObject(expected)
  })

  it('si falla guardar una pieza sigue con las demás', async () => {
    const { save, run } = setup([piece('a', '2026-11-06'), piece('b', '2026-11-06')])
    save.mockRejectedValueOnce(new Error('db'))
    expect(await run()).toMatchObject({ created: 1, omitted: 1, reasons: { errores: 1 } })
  })

  it('si Notion falla a la mitad, conserva lo ya hecho y entrega el error', async () => {
    const { client, run } = setup([piece('a', '2026-11-06'), piece('b', '2026-11-06')])
    client.pageCaption.mockResolvedValueOnce('uno').mockRejectedValueOnce(new NotionError('rate_limited'))
    const summary = await run()
    expect(summary.created).toBe(1)
    expect(summary.failure).toBeInstanceOf(NotionError)
  })

  it('si Notion falla de entrada, entrega el error', async () => {
    const { client, run } = setup([])
    client.resolveDataSource.mockRejectedValueOnce(new NotionError('object_not_found'))
    expect((await run()).failure).toBeInstanceOf(NotionError)
  })
})

describe('summaryText', () => {
  const base = { created: 0, updated: 0, omitted: 0, reasons: { sinFecha: 0, sinCambios: 0, editadas: 0, noBorrador: 0, errores: 0 } }

  it('dice cuántas y por qué', () => {
    expect(summaryText({ ...base, created: 3, updated: 1, omitted: 4, reasons: { ...base.reasons, sinFecha: 1, sinCambios: 2, editadas: 1 } }))
      .toBe('3 nuevas, 1 actualizada, 4 omitidas (1 sin fecha, 2 sin cambios, 1 editada en Planner).')
  })

  it('sin omitidas no agrega paréntesis', () => {
    expect(summaryText({ ...base, created: 1 })).toBe('1 nueva, 0 actualizadas, 0 omitidas.')
  })
})

describe('fecha movida al pasado', () => {
  const draft = (id: string, title: string | null = null) => ({ pageId: id, title })
  const run = (pages: NotionPage[], linked: { pageId: string; title: string | null }[], remote: Record<string, NotionPage | Error>) => {
    const client = {
      resolveDataSource: async () => 'ds',
      queryPieces: async () => pages,
      pageCaption: async () => '',
      getPage: vi.fn(async (id: string) => {
        const page = remote[id]
        if (!page || page instanceof Error) throw page ?? new Error('x')
        return page
      }),
    }
    return { client, summary: importCalendar({ client, databaseId: 'db', accounts, timezone: tz, now, save: async () => 'unchanged', linkedDrafts: async () => linked }) }
  }

  it('nombra el borrador y lo dice en el resultado', async () => {
    const { summary } = run([], [draft('a')], { a: piece('a', '2026-10-01', { title: 'Reel de octubre' }) })
    const done = await summary
    expect(done.pastDate).toEqual(['Reel de octubre'])
    expect(summaryText(done)).toContain('Revisa 1 borrador con fecha pasada en Notion')
    expect(summaryText(done)).toContain('Reel de octubre')
  })

  it('no abre lo que sigue por salir ni avisa de lo publicado o sin fecha', async () => {
    const { client, summary } = run([piece('hoy', '2026-11-06')], [draft('hoy'), draft('pub'), draft('sin')], {
      pub: piece('pub', '2026-10-01', { estado: '📤 Publicado' }),
      sin: piece('sin', null),
    })
    expect((await summary).pastDate).toEqual([])
    expect(client.getPage).not.toHaveBeenCalledWith('hoy')
  })

  it('una pieza que no se puede leer no rompe el resultado', async () => {
    const { summary } = run([], [draft('rota')], { rota: new Error('no') })
    const done = await summary
    expect(done.pastDate).toEqual([])
    expect(done.failure).toBeUndefined()
  })
})
