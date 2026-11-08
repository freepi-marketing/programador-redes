import { blocksToText, captionSections, dateColumnOf, missingColumns, type NotionBlock, type NotionPage } from './mapping'

const BASE = 'https://api.notion.com/v1'
const VERSION = '2026-03-11'
const PAUSE_MS = 350
const TIMEOUT_MS = 20_000
const MAX_RETRIES = 3
const MAX_WAIT_SEC = 30
const MAX_DEPTH = 3
/** Bloques cuyo contenido cuenta como parte del caption; las subpáginas no se abren. */
const EXPANDABLE = ['heading_1', 'heading_2', 'heading_3', 'toggle', 'callout', 'quote', 'paragraph', 'bulleted_list_item', 'numbered_list_item', 'column_list', 'column', 'synced_block']

export class NotionError extends Error {
  constructor(readonly code: string) {
    super(`Notion: ${code}`)
    this.name = 'NotionError'
  }
}

const MESSAGES: Record<string, string> = {
  unauthorized: 'Notion no aceptó el token. Revisa NOTION_TOKEN.',
  object_not_found: 'Notion no encuentra ese calendario: no existe o no está compartido con la integración. En Notion, abre el calendario, menú … → Conexiones y agrega la integración de Planner.',
  restricted_resource: 'La integración de Notion no tiene permiso de leer este calendario. Dale la capacidad "Leer contenido".',
  validation_error: 'Notion rechazó la consulta. Revisa que el enlace sea de una base de datos y que conserve su columna de fecha.',
  no_date_column: 'Este calendario no tiene una columna de tipo fecha. Agrega una llamada Fecha para saber qué día sale cada pieza.',
  ambiguous_date_column: 'Este calendario tiene varias columnas de fecha y ninguna se llama Fecha. Renombra a Fecha la del día de publicación.',
  rate_limited: 'Notion pidió esperar. Inténtalo de nuevo en un minuto.',
  network: 'No se pudo conectar con Notion. Inténtalo de nuevo.',
}

export function notionErrorMessage(error: unknown): string {
  if (error instanceof NotionError) return MESSAGES[error.code] ?? 'Notion devolvió un error. Inténtalo de nuevo en un rato.'
  return 'No se pudo leer el calendario de Notion.'
}

interface Options {
  token: string
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

export interface NotionCalendar { name: string; dataSourceId: string; dateProperty: string; missing: string[] }

interface List<T> { results?: T[]; has_more?: boolean; next_cursor?: string | null }

/** Solo lectura: Notion lo ven los clientes y aquí no hay ninguna operación que escriba. */
export function createNotionClient({ token, fetch: doFetch = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: Options) {
  let called = false

  async function send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await doFetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch {
      // El error original no se propaga: nada de lo que viaje en la petición debe llegar a los registros.
      throw new NotionError('network')
    }
  }

  async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    if (called) await sleep(PAUSE_MS)
    called = true
    const init: RequestInit = {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Notion-Version': VERSION, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }
    for (let attempt = 0; ; attempt++) {
      const res = await send(`${BASE}${path}`, init)
      if (res.ok) return res.json().catch(() => { throw new NotionError('network') }) as Promise<T>
      const busy = res.status === 429 || res.status === 529
      const waitSec = Number(res.headers.get('Retry-After')) || 1
      if (busy && attempt < MAX_RETRIES && waitSec <= MAX_WAIT_SEC) {
        await sleep(waitSec * 1000)
        continue
      }
      if (busy) throw new NotionError('rate_limited')
      const error = await res.json().catch(() => null) as { code?: string } | null
      throw new NotionError(error?.code ?? `http_${res.status}`)
    }
  }

  async function listBlocks(blockId: string): Promise<NotionBlock[]> {
    const blocks: NotionBlock[] = []
    let cursor: string | null | undefined
    do {
      const cursorParam: string = cursor ? `&start_cursor=${encodeURIComponent(cursor)}` : ''
      const page: List<NotionBlock> = await request('GET', `/blocks/${encodeURIComponent(blockId)}/children?page_size=100${cursorParam}`)
      blocks.push(...(page.results ?? []))
      cursor = page.has_more ? page.next_cursor : null
    } while (cursor)
    return blocks
  }

  async function withChildren(blocks: NotionBlock[], depth = 0): Promise<NotionBlock[]> {
    const flat: NotionBlock[] = []
    for (const block of blocks) {
      flat.push(block)
      if (block.has_children && depth < MAX_DEPTH && EXPANDABLE.includes(block.type)) {
        flat.push(...await withChildren(await listBlocks(block.id), depth + 1))
      }
    }
    return flat
  }

  return {
    listBlocks,

    /** Desde 2025 las columnas y las consultas van por data source; se usa el primero. */
    async readCalendar(databaseId: string): Promise<NotionCalendar> {
      const db = await request<{ title?: { plain_text?: string }[]; data_sources?: { id: string }[] }>('GET', `/databases/${encodeURIComponent(databaseId)}`)
      const dataSourceId = db.data_sources?.[0]?.id
      if (!dataSourceId) throw new NotionError('object_not_found')
      const source = await request<{ properties?: Record<string, unknown> }>('GET', `/data_sources/${encodeURIComponent(dataSourceId)}`)
      const properties = source.properties ?? {}
      const date = dateColumnOf(properties)
      if ('problem' in date) throw new NotionError(date.problem)
      return { name: (db.title ?? []).map((t) => t.plain_text ?? '').join(''), dataSourceId, dateProperty: date.name, missing: missingColumns(properties) }
    },

    /** Piezas con fecha entre dos días, inclusive. */
    async queryRange(dataSourceId: string, dateProperty: string, fromDay: string, toDay: string): Promise<NotionPage[]> {
      const pages: NotionPage[] = []
      let cursor: string | null | undefined
      do {
        const page: List<NotionPage> = await request('POST', `/data_sources/${encodeURIComponent(dataSourceId)}/query`, {
          page_size: 100,
          filter: { and: [{ property: dateProperty, date: { on_or_after: fromDay } }, { property: dateProperty, date: { on_or_before: toDay } }] },
          ...(cursor ? { start_cursor: cursor } : {}),
        })
        pages.push(...(page.results ?? []))
        cursor = page.has_more ? page.next_cursor : null
      } while (cursor)
      return pages
    },

    async getPage(pageId: string): Promise<NotionPage> {
      return request<NotionPage>('GET', `/pages/${encodeURIComponent(pageId)}`)
    },

    /** Todo el texto de la página (guion, notas, caption), para dar contexto a "Sugerir con IA". */
    async pageText(pageId: string): Promise<string> {
      return blocksToText(await withChildren(await listBlocks(pageId)))
    },

    /** Caption final; si no tiene texto, el de SEO; si tampoco, vacío. */
    async pageCaption(pageId: string): Promise<string> {
      for (const blocks of captionSections(await listBlocks(pageId))) {
        const text = blocksToText(await withChildren(blocks))
        if (text) return text
      }
      return ''
    },
  }
}
