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

const prop = (page: NotionPage, name: string) => (page.properties[name] ?? {}) as Record<string, unknown>
const selectName = (page: NotionPage, name: string) => {
  const select = prop(page, name).select as { name?: string } | null | undefined
  return select?.name ?? null
}

export function readPiece(page: NotionPage): Piece {
  const title = plainText(prop(page, 'Pieza').title).trim().slice(0, TITLE_LIMIT)
  const date = prop(page, 'Fecha').date as { start?: string; time_zone?: string | null } | null | undefined
  const plataformas = prop(page, 'Plataforma').multi_select as { name: string }[] | undefined
  return {
    pageId: page.id,
    title: title || null,
    date: date?.start ? { start: date.start, timeZone: date.time_zone ?? null } : null,
    estado: selectName(page, 'Estado'),
    formato: selectName(page, 'Formato'),
    plataformas: (plataformas ?? []).map((p) => p.name),
  }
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
  const level = headingLevel(blocks[start])!
  const result = blocks[start].has_children ? [blocks[start]] : []
  for (const block of blocks.slice(start + 1)) {
    const other = headingLevel(block)
    // Un divisor también cierra: mejor un caption corto que publicar notas internas.
    if (block.type === 'divider' || (other !== null && other <= level)) break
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
