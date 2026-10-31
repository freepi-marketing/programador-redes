import { describe, expect, it, vi } from 'vitest'
import { createNotionClient, NotionError, notionErrorMessage } from './client'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })

function setup(responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>(async () => {
    const next = responses.shift()
    if (!next) throw new Error('sin más respuestas')
    return next
  })
  const sleep = vi.fn(async () => {})
  return { fetchMock, sleep, client: createNotionClient({ token: 'secreto', fetch: fetchMock, sleep }) }
}

const urlOf = (call: Parameters<typeof fetch>) => String(call[0])
const initOf = (call: Parameters<typeof fetch>) => call[1]!

describe('createNotionClient', () => {
  it('manda token y versión, y resuelve el primer data source', async () => {
    const { client, fetchMock } = setup([json({ data_sources: [{ id: 'ds1', name: 'x' }] })])
    expect(await client.resolveDataSource('db1')).toBe('ds1')
    const call = fetchMock.mock.calls[0]
    expect(urlOf(call)).toBe('https://api.notion.com/v1/databases/db1')
    expect(initOf(call).method).toBe('GET')
    expect(initOf(call).headers).toMatchObject({ Authorization: 'Bearer secreto', 'Notion-Version': '2026-03-11' })
  })

  it('consulta paginando con el filtro de fecha', async () => {
    const { client, fetchMock } = setup([
      json({ results: [{ id: 'a', properties: {} }], has_more: true, next_cursor: 'c2' }),
      json({ results: [{ id: 'b', properties: {} }], has_more: false, next_cursor: null }),
    ])
    const pages = await client.queryPieces('ds1', '2026-11-01')
    expect(pages.map((p) => p.id)).toEqual(['a', 'b'])
    const first = fetchMock.mock.calls[0]
    expect(urlOf(first)).toBe('https://api.notion.com/v1/data_sources/ds1/query')
    expect(initOf(first).method).toBe('POST')
    expect(JSON.parse(String(initOf(first).body))).toEqual({
      page_size: 100,
      filter: { or: [{ property: 'Fecha', date: { on_or_after: '2026-11-01' } }, { property: 'Fecha', date: { is_empty: true } }] },
    })
    expect(JSON.parse(String(initOf(fetchMock.mock.calls[1]).body)).start_cursor).toBe('c2')
  })

  it('lista bloques con paginación y pausa entre llamadas', async () => {
    const { client, fetchMock, sleep } = setup([
      json({ results: [{ id: 'a', type: 'paragraph', has_children: false }], has_more: true, next_cursor: 'c2' }),
      json({ results: [{ id: 'b', type: 'paragraph', has_children: false }], has_more: false, next_cursor: null }),
    ])
    expect((await client.listBlocks('p1')).map((b) => b.id)).toEqual(['a', 'b'])
    expect(urlOf(fetchMock.mock.calls[0])).toBe('https://api.notion.com/v1/blocks/p1/children?page_size=100')
    expect(urlOf(fetchMock.mock.calls[1])).toBe('https://api.notion.com/v1/blocks/p1/children?page_size=100&start_cursor=c2')
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(sleep).toHaveBeenCalledWith(350)
  })

  it('caption: prefiere el final y cae al de SEO', async () => {
    const heading = (t: string) => ({ id: t, type: 'heading_2', has_children: false, heading_2: { rich_text: [{ plain_text: t }] } })
    const para = (t: string) => ({ id: t, type: 'paragraph', has_children: false, paragraph: { rich_text: [{ plain_text: t }] } })
    const a = setup([json({ results: [heading('📝 Caption IG (SEO)'), para('seo'), heading('✅ Caption final'), para('final')], has_more: false })])
    expect(await a.client.pageCaption('p')).toBe('final')
    const b = setup([json({ results: [heading('✅ Caption final'), heading('📝 Caption IG (SEO)'), para('seo')], has_more: false })])
    expect(await b.client.pageCaption('p')).toBe('seo')
    const c = setup([json({ results: [heading('Guion'), para('x')], has_more: false })])
    expect(await c.client.pageCaption('p')).toBe('')
  })

  it('caption: entra a los hijos del encabezado desplegable, sin abrir subpáginas', async () => {
    const { client, fetchMock } = setup([
      json({ results: [
        { id: 'h', type: 'heading_2', has_children: true, heading_2: { rich_text: [{ plain_text: 'Caption final' }] } },
        { id: 'sub', type: 'child_page', has_children: true },
      ], has_more: false }),
      json({ results: [{ id: 't', type: 'paragraph', has_children: false, paragraph: { rich_text: [{ plain_text: 'dentro' }] } }], has_more: false }),
    ])
    expect(await client.pageCaption('p')).toBe('dentro')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('solo lee: nunca usa PATCH, PUT ni DELETE ni otras rutas', async () => {
    const { client, fetchMock } = setup([
      json({ data_sources: [{ id: 'ds' }] }),
      json({ results: [], has_more: false }),
      json({ results: [], has_more: false }),
    ])
    await client.resolveDataSource('db')
    await client.queryPieces('ds', '2026-11-01')
    await client.pageCaption('p')
    for (const call of fetchMock.mock.calls) {
      const method = initOf(call).method
      expect(['GET', 'POST']).toContain(method)
      if (method === 'POST') expect(urlOf(call)).toMatch(/\/v1\/data_sources\/[^/]+\/query$/)
    }
  })

  it('ante 429 espera lo que pide Retry-After y reintenta', async () => {
    const { client, sleep, fetchMock } = setup([
      json({ code: 'rate_limited' }, 429, { 'Retry-After': '2' }),
      json({ data_sources: [{ id: 'ds' }] }),
    ])
    expect(await client.resolveDataSource('db')).toBe('ds')
    expect(sleep).toHaveBeenCalledWith(2000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('se rinde tras varios 429', async () => {
    const { client, fetchMock } = setup(Array.from({ length: 4 }, () => json({ code: 'rate_limited' }, 429, { 'Retry-After': '1' })))
    await expect(client.resolveDataSource('db')).rejects.toMatchObject({ code: 'rate_limited' })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it.each([
    [401, 'unauthorized'], [404, 'object_not_found'], [403, 'restricted_resource'], [400, 'validation_error'],
  ])('un %i da el error %s', async (status, code) => {
    const { client } = setup([json({ code, message: 'en inglés' }, status)])
    await expect(client.resolveDataSource('db')).rejects.toMatchObject({ code })
  })

  it('una falla de red es un error propio y no expone el token', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => { throw new Error('fallo Bearer secreto') })
    const client = createNotionClient({ token: 'secreto', fetch: fetchMock, sleep: async () => {} })
    const err = await client.resolveDataSource('db').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(NotionError)
    expect((err as NotionError).code).toBe('network')
    expect(String((err as NotionError).message)).not.toContain('secreto')
  })

  it('una base sin data sources se trata como no compartida', async () => {
    const { client } = setup([json({ data_sources: [] })])
    await expect(client.resolveDataSource('db')).rejects.toMatchObject({ code: 'object_not_found' })
  })
})

describe('notionErrorMessage', () => {
  it('explica en español', () => {
    expect(notionErrorMessage(new NotionError('unauthorized'))).toMatch(/token/i)
    expect(notionErrorMessage(new NotionError('object_not_found'))).toMatch(/compartido/)
    expect(notionErrorMessage(new NotionError('validation_error'))).toMatch(/columnas/)
    expect(notionErrorMessage(new NotionError('rate_limited'))).toMatch(/minuto/)
    expect(notionErrorMessage(new NotionError('network'))).toMatch(/conectar/)
    expect(notionErrorMessage(new Error('x'))).toMatch(/No se pudo/)
  })
})
