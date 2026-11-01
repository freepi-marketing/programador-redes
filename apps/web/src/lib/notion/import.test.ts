import { describe, expect, it, vi } from 'vitest'
import { NotionError } from './client'
import { importPieces, monthRows, summaryText, type SaveResult } from './import'
import type { NotionPage } from './mapping'

const tz = 'America/Mexico_City'
const now = new Date('2026-11-05T18:00:00.000Z')
const month = '2026-11'
const accounts = [
  { id: 'ig', network: 'instagram' as const, status: 'active' },
  { id: 'fb', network: 'facebook' as const, status: 'active' },
]

function piece(id: string, fecha: string | null, extra: { estado?: string; formato?: string; plataforma?: string[]; title?: string } = {}): NotionPage {
  return {
    id,
    properties: {
      Pieza: { type: 'title', title: [{ plain_text: extra.title ?? `Pieza ${id}` }] },
      Fecha: { type: 'date', date: fecha ? { start: fecha } : null },
      Estado: { type: 'select', select: { name: extra.estado ?? '⬜ Pendiente' } },
      Formato: { type: 'select', select: { name: extra.formato ?? '🎬 Reel' } },
      Plataforma: { type: 'multi_select', multi_select: (extra.plataforma ?? ['📸 Instagram']).map((name) => ({ name })) },
    },
  }
}

function setup(pages: NotionPage[], pageIds: string[], result: SaveResult = 'created') {
  const client = {
    readCalendar: vi.fn(async () => ({ name: 'Cal', dataSourceId: 'ds', dateProperty: 'Fecha', missing: [] })),
    queryRange: vi.fn(async () => pages),
    pageCaption: vi.fn(async (id: string) => `caption ${id}`),
  }
  const save = vi.fn(async () => result)
  return { client, save, run: () => importPieces({ client, databaseId: 'db', month, pageIds, accounts, timezone: tz, now, save }) }
}

describe('monthRows', () => {
  const rows = (pages: NotionPage[], posts: Parameters<typeof monthRows>[0]['posts'] = []) => monthRows({ pages, posts, month, timezone: tz, now })

  it('deja solo el mes en la zona de la marca, en orden de fecha', () => {
    const result = rows([
      piece('b', '2026-11-20'),
      piece('a', '2026-11-06'),
      piece('oct', '2026-10-31'),
      // 02:00 UTC del 1 de diciembre todavía es 30 de noviembre en México.
      piece('fin', '2026-12-01T02:00:00.000Z'),
      piece('dic', '2026-12-01'),
      piece('sin', null),
    ])
    expect(result.map((r) => [r.pageId, r.day])).toEqual([['a', '2026-11-06'], ['b', '2026-11-20'], ['fin', '2026-11-30']])
  })

  it('lo nuevo se puede traer y muestra sus datos de Notion', () => {
    expect(rows([piece('a', '2026-11-06', { title: 'Reel', formato: '🗂 Carrusel', estado: '✅ Listo' })])[0]).toEqual({
      pageId: 'a', title: 'Reel', day: '2026-11-06', formato: '🗂 Carrusel', estado: '✅ Listo', importable: true, label: null,
    })
  })

  it('hoy se puede traer; lo pasado no', () => {
    const [past, today] = rows([piece('past', '2026-11-04'), piece('today', '2026-11-05')])
    expect(past).toMatchObject({ importable: false, label: 'Fecha pasada' })
    expect(today).toMatchObject({ importable: true, label: null })
  })

  it('lo publicado en Notion no se puede traer', () => {
    expect(rows([piece('a', '2026-11-06', { estado: '📤 Publicado' })])[0]).toMatchObject({ importable: false, label: 'Publicada en Notion' })
  })

  const synced = { notion_page_id: 'a', updated_at: '2026-11-01T00:00:00Z', notion_synced_at: '2026-11-01T00:00:00Z' }

  it('un borrador ya importado se puede volver a traer', () => {
    expect(rows([piece('a', '2026-11-06')], [{ ...synced, post_targets: [{ status: 'draft' }] }])[0]).toMatchObject({ importable: true, label: 'Ya importada' })
    expect(rows([piece('a', '2026-11-06')], [{ ...synced, post_targets: [] }])[0]).toMatchObject({ importable: true, label: 'Ya importada' })
  })

  it('un borrador editado en Planner no se pisa', () => {
    const edited = { ...synced, updated_at: '2026-11-02T00:00:00Z', post_targets: [{ status: 'draft' as const }] }
    expect(rows([piece('a', '2026-11-06')], [edited])[0]).toMatchObject({ importable: false, label: 'Editada en Planner' })
  })

  it('lo programado o publicado en Planner se nombra por su estado', () => {
    expect(rows([piece('a', '2026-11-06')], [{ ...synced, post_targets: [{ status: 'draft' }, { status: 'scheduled' }] }])[0]).toMatchObject({ importable: false, label: 'Programada' })
    expect(rows([piece('a', '2026-11-06')], [{ ...synced, post_targets: [{ status: 'scheduled' }, { status: 'published' }] }])[0]).toMatchObject({ importable: false, label: 'Publicada' })
  })

  it('lo pasado que ya se importó dice ambas cosas', () => {
    expect(rows([piece('a', '2026-11-04')], [{ ...synced, post_targets: [{ status: 'draft' }] }])[0]).toMatchObject({ importable: false, label: 'Fecha pasada · ya importada' })
  })

  it('una pieza sin Formato ni Estado se lista sin fallar', () => {
    const page: NotionPage = { id: 'a', properties: { Name: { type: 'title', title: [] }, Día: { type: 'date', date: { start: '2026-11-06' } } } }
    expect(rows([page])[0]).toMatchObject({ title: null, formato: null, estado: null, importable: true })
  })
})

describe('importPieces', () => {
  it('consulta el mes con un día de margen y guarda el borrador', async () => {
    const { client, save, run } = setup([piece('a', '2026-11-05')], ['a'])
    const summary = await run()
    expect(client.readCalendar).toHaveBeenCalledWith('db')
    expect(client.queryRange).toHaveBeenCalledWith('ds', 'Fecha', '2026-10-31', '2026-12-01')
    expect(save).toHaveBeenCalledWith({
      pageId: 'a', title: 'Pieza a', caption: 'caption a', scheduledAt: '2026-11-05T16:00:00.000Z',
      targets: [{ social_account_id: 'ig', format: 'reel', options: {}, media_ids: [] }],
    })
    expect(summary).toMatchObject({ created: 1, updated: 0, omitted: 0 })
  })

  it('una sola pieza: lee solo el cuerpo de la elegida', async () => {
    const { client, save, run } = setup([piece('a', '2026-11-06'), piece('b', '2026-11-07')], ['b'])
    await run()
    expect(client.pageCaption.mock.calls).toEqual([['b']])
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('rechaza lo que no es del calendario o del mes, sin leerlo ni guardarlo', async () => {
    const { client, save, run } = setup([piece('dic', '2026-12-02')], ['otra-marca', 'dic'])
    const summary = await run()
    expect(save).not.toHaveBeenCalled()
    expect(client.pageCaption).not.toHaveBeenCalled()
    expect(summary).toMatchObject({ created: 0, omitted: 2, reasons: { noDisponibles: 2 } })
  })

  it('vuelve a revisar en el servidor: nada pasado ni publicado', async () => {
    const { client, save, run } = setup([piece('viejo', '2026-11-04'), piece('pub', '2026-11-06', { estado: '📤 Publicado' })], ['viejo', 'pub'])
    const summary = await run()
    expect(save).not.toHaveBeenCalled()
    expect(client.pageCaption).not.toHaveBeenCalled()
    expect(summary).toMatchObject({ omitted: 2, reasons: { noDisponibles: 2 } })
  })

  it('un id repetido se trae una vez', async () => {
    const { save, run } = setup([piece('a', '2026-11-06')], ['a', 'a'])
    await run()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('sin cuentas que coincidan o sin formato, importa sin destinos', async () => {
    const { save, run } = setup([
      piece('tt', '2026-11-06', { plataforma: ['▶️ YouTube'] }),
      piece('raro', '2026-11-06', { formato: 'Podcast' }),
    ], ['tt', 'raro'])
    await run()
    expect(save.mock.calls.map((c) => (c as unknown as [{ targets: unknown[] }])[0].targets)).toEqual([[], []])
  })

  it('un calendario sin Formato ni Plataforma importa sin destinos', async () => {
    const page: NotionPage = { id: 'a', properties: { Name: { type: 'title', title: [{ plain_text: 'X' }] }, Día: { type: 'date', date: { start: '2026-11-06' } } } }
    const { save, run } = setup([page], ['a'])
    await run()
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ title: 'X', targets: [] }))
  })

  it.each([
    ['updated', { updated: 1 }],
    ['unchanged', { omitted: 1, reasons: { sinCambios: 1 } }],
    ['edited', { omitted: 1, reasons: { editadas: 1 } }],
    ['not_draft', { omitted: 1, reasons: { noBorrador: 1 } }],
  ] as const)('el resultado %s se cuenta', async (result, expected) => {
    const { run } = setup([piece('a', '2026-11-06')], ['a'], result)
    expect(await run()).toMatchObject(expected)
  })

  it('si falla guardar una pieza sigue con las demás', async () => {
    const { save, run } = setup([piece('a', '2026-11-06'), piece('b', '2026-11-06')], ['a', 'b'])
    save.mockRejectedValueOnce(new Error('db'))
    expect(await run()).toMatchObject({ created: 1, omitted: 1, reasons: { errores: 1 } })
  })

  it('si Notion falla a la mitad, conserva lo ya hecho y entrega el error', async () => {
    const { client, run } = setup([piece('a', '2026-11-06'), piece('b', '2026-11-07')], ['a', 'b'])
    client.pageCaption.mockResolvedValueOnce('uno').mockRejectedValueOnce(new NotionError('rate_limited'))
    const summary = await run()
    expect(summary.created).toBe(1)
    expect(summary.failure).toBeInstanceOf(NotionError)
  })

  it('si Notion falla de entrada, entrega el error', async () => {
    const { client, run } = setup([], ['a'])
    client.readCalendar.mockRejectedValueOnce(new NotionError('object_not_found'))
    expect((await run()).failure).toBeInstanceOf(NotionError)
  })
})

describe('summaryText', () => {
  const base = { created: 0, updated: 0, omitted: 0, reasons: { noDisponibles: 0, sinCambios: 0, editadas: 0, noBorrador: 0, errores: 0 } }

  it('dice cuántas y por qué', () => {
    expect(summaryText({ ...base, created: 3, updated: 1, omitted: 4, reasons: { ...base.reasons, noDisponibles: 1, sinCambios: 2, editadas: 1 } }))
      .toBe('3 nuevas, 1 actualizada, 4 omitidas (1 ya no disponible, 2 sin cambios, 1 editada en Planner).')
  })

  it('sin omitidas no agrega paréntesis', () => {
    expect(summaryText({ ...base, created: 1 })).toBe('1 nueva, 0 actualizadas, 0 omitidas.')
  })
})

describe('fecha movida al pasado', () => {
  const draft = (id: string, title: string | null = null) => ({ pageId: id, title })
  const run = (pages: NotionPage[], linked: { pageId: string; title: string | null }[], remote: Record<string, NotionPage | Error>) => {
    const client = {
      readCalendar: async () => ({ name: 'Cal', dataSourceId: 'ds', dateProperty: 'Fecha', missing: [] }),
      queryRange: async () => pages,
      pageCaption: async () => '',
      getPage: vi.fn(async (id: string) => {
        const page = remote[id]
        if (!page || page instanceof Error) throw page ?? new Error('x')
        return page
      }),
    }
    return { client, summary: importPieces({ client, databaseId: 'db', month, pageIds: [], accounts, timezone: tz, now, save: async () => 'unchanged', linkedDrafts: async () => linked }) }
  }

  it('nombra el borrador y lo dice en el resultado', async () => {
    const { summary } = run([], [draft('a')], { a: piece('a', '2026-10-01', { title: 'Reel de octubre' }) })
    const done = await summary
    expect(done.pastDate).toEqual(['Reel de octubre'])
    expect(summaryText(done)).toContain('Revisa 1 borrador con fecha pasada en Notion')
    expect(summaryText(done)).toContain('Reel de octubre')
  })

  it('no abre lo que sigue por salir aunque no se haya elegido, ni avisa de lo publicado o sin fecha', async () => {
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
