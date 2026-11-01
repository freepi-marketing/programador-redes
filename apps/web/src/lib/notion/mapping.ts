import type { Format, Network } from '@programador/publishers/rules'
import { formatFor, type ContentType } from '@/lib/posts/content-type'
import { brandLocalToUtc, dayKeyInTz } from '@/lib/time'

export interface NotionPage { id: string; properties: Record<string, unknown> }
export interface NotionBlock { id: string; type: string; has_children: boolean; [key: string]: unknown }
export interface NotionDate { start: string; timeZone: string | null }
export interface Piece {
  pageId: string
  title: string | null
  date: NotionDate | null
  estado: string | null
  formato: string | null
  plataformas: string[]
}
export interface PieceAccount { id: string; network: Network; status: string }
export interface DraftTarget { social_account_id: string; format: Format; options: Record<string, never>; media_ids: string[] }

const TITLE_LIMIT = 500
const DRAFT_HOUR = '10:00'

/** Sin emojis, acentos ni mayúsculas: Notion puede variar el adorno de las opciones. */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim()
}

function plainText(rich: unknown): string {
  if (!Array.isArray(rich)) return ''
  return rich.map((r: { plain_text?: unknown }) => (typeof r?.plain_text === 'string' ? r.plain_text : '')).join('')
}

type Column = Record<string, unknown>
const columns = (properties: Record<string, unknown>) => Object.entries(properties) as [string, Column][]
const byName = (properties: Record<string, unknown>, name: string) => columns(properties).find(([key]) => normalize(key) === name)?.[1]

/** La columna llamada Fecha o, si no, la única de tipo fecha. Sirve igual para el esquema y para una página. */
export function dateColumnOf(properties: Record<string, unknown>): { name: string } | { problem: 'no_date_column' | 'ambiguous_date_column' } {
  const dates = columns(properties).filter(([, column]) => column.type === 'date').map(([name]) => name)
  const named = dates.find((name) => normalize(name) === 'fecha')
  if (named) return { name: named }
  if (dates.length === 1) return { name: dates[0] }
  return { problem: dates.length ? 'ambiguous_date_column' : 'no_date_column' }
}

export function missingColumns(properties: Record<string, unknown>): string[] {
  return ['Estado', 'Formato', 'Plataforma'].filter((name) => !byName(properties, normalize(name)))
}

/** Cada calendario elige el tipo de sus columnas: una opción, varias o estado. */
function optionNames(column: Column | undefined): string[] {
  if (!column) return []
  const one = (column.select ?? column.status) as { name?: string } | null | undefined
  if (one?.name) return [one.name]
  return ((column.multi_select ?? []) as { name: string }[]).map((o) => o.name)
}

export function readPiece(page: NotionPage): Piece {
  const titleColumn = columns(page.properties).find(([, column]) => column.type === 'title')?.[1]
  const title = plainText(titleColumn?.title).trim().slice(0, TITLE_LIMIT)
  const dateColumn = dateColumnOf(page.properties)
  const date = ('name' in dateColumn ? (page.properties[dateColumn.name] as Column).date : null) as { start?: string; time_zone?: string | null } | null | undefined
  return {
    pageId: page.id,
    title: title || null,
    date: date?.start ? { start: date.start, timeZone: date.time_zone ?? null } : null,
    estado: optionNames(byName(page.properties, 'estado'))[0] ?? null,
    formato: optionNames(byName(page.properties, 'formato'))[0] ?? null,
    plataformas: optionNames(byName(page.properties, 'plataforma')),
  }
}

const NOTION_HOST = /(^|\.)notion\.(so|site|com)$/

/** Id con guiones a partir del id o de un enlace; el `?v=` de un enlace es la vista, no la base. */
export function parseNotionId(input: string): string | null {
  const value = input.trim().toLowerCase()
  let raw = value
  if (!/^[0-9a-f-]{32,36}$/.test(value)) {
    let url: URL
    try {
      url = new URL(/^https?:\/\//.test(value) ? value : `https://${value}`)
    } catch {
      return null
    }
    if (!NOTION_HOST.test(url.hostname)) return null
    raw = /[0-9a-f]{32}$|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.exec(url.pathname.replace(/\/+$/, ''))?.[0] ?? ''
  }
  const hex = raw.replaceAll('-', '')
  if (!/^[0-9a-f]{32}$/.test(hex)) return null
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

const CONTENT_TYPES: Record<string, ContentType> = {
  reel: 'reel',
  'capsula alexis': 'reel',
  carrusel: 'carrusel',
  stories: 'story',
  'post estatico': 'imagen',
  'video largo': 'video',
}

export function contentTypeOf(formato: string | null): ContentType | null {
  return formato ? CONTENT_TYPES[normalize(formato)] ?? null : null
}

/** "Facebook + TikTok" es una sola opción en Notion y dos redes aquí; YouTube no se publica desde el programador. */
export function networksOf(plataformas: string[]): Network[] {
  const text = plataformas.map(normalize).join(' ')
  return (['instagram', 'facebook', 'tiktok'] as const).filter((n) => text.includes(n))
}

export function targetsFor(type: ContentType | null, networks: Network[], accounts: PieceAccount[]): DraftTarget[] {
  if (!type) return []
  const targets: DraftTarget[] = []
  for (const network of networks) {
    const format = formatFor(network, type)
    if (!format) continue
    for (const a of accounts) {
      if (a.network === network && a.status === 'active') targets.push({ social_account_id: a.id, format, options: {}, media_ids: [] })
    }
  }
  return targets
}

export function scheduledAtOf(date: NotionDate, tz: string): string {
  if (!date.start.includes('T')) return brandLocalToUtc(`${date.start}T${DRAFT_HOUR}`, tz)
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(date.start)) return new Date(date.start).toISOString()
  return brandLocalToUtc(date.start.slice(0, 16), date.timeZone ?? tz)
}

export function isUpcoming(scheduledAt: string, today: string, tz: string): boolean {
  return dayKeyInTz(scheduledAt, tz) >= today
}

export function isPublished(estado: string | null): boolean {
  return estado !== null && normalize(estado) === 'publicado'
}

const blockRich = (block: NotionBlock) => plainText((block[block.type] as { rich_text?: unknown } | undefined)?.rich_text)
const headingLevel = (block: NotionBlock) => {
  const match = /^heading_(\d)$/.exec(block.type)
  return match ? Number(match[1]) : null
}

function section(blocks: NotionBlock[], name: string): NotionBlock[] {
  const start = blocks.findIndex((b) => headingLevel(b) !== null && normalize(blockRich(b)) === name)
  if (start < 0) return []
  const result = blocks[start].has_children ? [blocks[start]] : []
  for (const block of blocks.slice(start + 1)) {
    // Cualquier encabezado o divisor cierra: mejor un caption corto que publicar notas internas.
    if (block.type === 'divider' || headingLevel(block) !== null) break
    result.push(block)
  }
  return result
}

/** Secciones de caption, en orden de preferencia: la final y la de SEO. */
export function captionSections(blocks: NotionBlock[]): NotionBlock[][] {
  return [section(blocks, 'caption final'), section(blocks, 'caption ig seo')]
}

const LIST_TYPES = ['bulleted_list_item', 'numbered_list_item']
const TEXT_TYPES = ['paragraph', 'quote', 'callout', 'code', 'toggle', 'to_do', ...LIST_TYPES]

export function blocksToText(blocks: NotionBlock[]): string {
  let out = ''
  let previous: string | null = null
  let number = 0
  for (const block of blocks) {
    if (!TEXT_TYPES.includes(block.type)) continue
    const text = blockRich(block).trim()
    if (!text) continue
    number = block.type === 'numbered_list_item' && previous === block.type ? number + 1 : 1
    const prefix = block.type === 'bulleted_list_item' ? '• ' : block.type === 'numbered_list_item' ? `${number}. ` : ''
    const sameList = previous === block.type && LIST_TYPES.includes(block.type)
    out += (out ? (sameList ? '\n' : '\n\n') : '') + prefix + text
    previous = block.type
  }
  return out
}

export function notionPageUrl(pageId: string): string {
  return `https://www.notion.so/${pageId.replaceAll('-', '')}`
}

export interface NotionContext { title: string | null; url: string }

export function notionContext(post: { title: string | null; notion_page_id: string | null }): NotionContext | null {
  return post.notion_page_id ? { title: post.title, url: notionPageUrl(post.notion_page_id) } : null
}
