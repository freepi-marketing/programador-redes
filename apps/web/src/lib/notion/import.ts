import { STATUS_LABEL, type TargetStatus } from '@/lib/posts/status'
import { dayKeyInTz, shiftDay } from '@/lib/time'
import type { NotionCalendar } from './client'
import { monthRange } from './month'
import { contentTypeOf, isPublished, isUpcoming, networksOf, readPiece, scheduledAtOf, targetsFor, type DraftTarget, type NotionPage, type Piece, type PieceAccount } from './mapping'

export type SaveResult = 'created' | 'updated' | 'unchanged' | 'edited' | 'not_draft'

export interface DraftInput {
  pageId: string
  title: string | null
  caption: string
  scheduledAt: string
  targets: DraftTarget[]
}

export interface ImportCounts {
  created: number
  updated: number
  omitted: number
  reasons: { noDisponibles: number; sinCambios: number; editadas: number; noBorrador: number; errores: number }
  /** Borradores cuya fecha en Notion pasó a ser anterior a hoy: aquí siguen con la fecha vieja. */
  pastDate?: string[]
}

export interface ImportSummary extends ImportCounts {
  pastDate: string[]
  /** Notion falló: los conteos son lo que alcanzó a guardarse. */
  failure?: unknown
}

interface MonthPiece { piece: Piece; scheduledAt: string; day: string; upcoming: boolean }

/** Piezas del mes en la zona de la marca, en orden. Sin fecha no pertenecen a ningún mes. */
function monthPieces(pages: NotionPage[], month: string, timezone: string, now: Date): MonthPiece[] {
  const today = dayKeyInTz(now.toISOString(), timezone)
  const pieces: MonthPiece[] = []
  for (const page of pages) {
    const piece = readPiece(page)
    if (!piece.date) continue
    const scheduledAt = scheduledAtOf(piece.date, timezone)
    const day = dayKeyInTz(scheduledAt, timezone)
    if (day.startsWith(`${month}-`)) pieces.push({ piece, scheduledAt, day, upcoming: isUpcoming(scheduledAt, today, timezone) })
  }
  return pieces.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
}

const canImport = ({ piece, upcoming }: MonthPiece) => upcoming && !isPublished(piece.estado)

export interface MonthRow {
  pageId: string
  title: string | null
  day: string
  formato: string | null
  estado: string | null
  importable: boolean
  label: string | null
}

export interface LinkedPost {
  notion_page_id: string | null
  updated_at: string
  notion_synced_at: string | null
  post_targets: { status: TargetStatus }[]
}

export function monthRows({ pages, posts, month, timezone, now }: { pages: NotionPage[]; posts: LinkedPost[]; month: string; timezone: string; now: Date }): MonthRow[] {
  const linked = new Map(posts.map((p) => [p.notion_page_id, p]))
  return monthPieces(pages, month, timezone, now).map((item) => {
    const { piece, day } = item
    const post = linked.get(piece.pageId)
    const live = post?.post_targets.filter((t) => t.status !== 'draft') ?? []
    const edited = Boolean(post?.notion_synced_at && post.updated_at > post.notion_synced_at)
    let label: string | null = post ? 'Ya importada' : null
    if (isPublished(piece.estado)) label = 'Publicada en Notion'
    else if (live.length) label = STATUS_LABEL[(live.find((t) => t.status === 'published') ?? live[0]).status]
    else if (!item.upcoming) label = post ? 'Fecha pasada · ya importada' : 'Fecha pasada'
    else if (edited) label = 'Editada en Planner'
    return {
      pageId: piece.pageId, title: piece.title, day, formato: piece.formato, estado: piece.estado,
      importable: canImport(item) && !live.length && !edited,
      label,
    }
  })
}

interface Deps {
  client: {
    readCalendar(databaseId: string): Promise<Pick<NotionCalendar, 'dataSourceId' | 'dateProperty'>>
    queryRange(dataSourceId: string, dateProperty: string, fromDay: string, toDay: string): Promise<NotionPage[]>
    pageCaption(pageId: string): Promise<string>
    getPage?(pageId: string): Promise<NotionPage>
  }
  /** Borradores por salir del mes que vienen de Notion; una fecha movida a otro mes ya no aparece en la consulta. */
  linkedDrafts?: () => Promise<{ pageId: string; title: string | null }[]>
  databaseId: string
  month: string
  pageIds: string[]
  accounts: PieceAccount[]
  timezone: string
  now: Date
  save(draft: DraftInput): Promise<SaveResult>
}

const MAX_DRAFT_CHECKS = 30

const REASON: Partial<Record<SaveResult, keyof ImportCounts['reasons']>> = { unchanged: 'sinCambios', edited: 'editadas', not_draft: 'noBorrador' }

/** Lee el mes en Notion: una página solo se trae si aparece ahí, así no entra nada de otro calendario o mes. */
export async function queryMonth(client: Deps['client'], calendar: Pick<NotionCalendar, 'dataSourceId' | 'dateProperty'>, month: string): Promise<NotionPage[]> {
  const { first, last } = monthRange(month)
  // Un día de margen en la consulta: el corte exacto depende de la zona de la marca.
  return client.queryRange(calendar.dataSourceId, calendar.dateProperty, shiftDay(first, -1), shiftDay(last, 1))
}

export async function importPieces({ client, databaseId, month, pageIds, accounts, timezone, now, save, linkedDrafts }: Deps): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, omitted: 0, reasons: { noDisponibles: 0, sinCambios: 0, editadas: 0, noBorrador: 0, errores: 0 }, pastDate: [] }
  const omit = (reason: keyof ImportCounts['reasons']) => {
    summary.omitted++
    summary.reasons[reason]++
  }
  const today = dayKeyInTz(now.toISOString(), timezone)
  try {
    const pieces = monthPieces(await queryMonth(client, await client.readCalendar(databaseId), month), month, timezone, now)
    const wanted = new Set(pageIds)
    const available = pieces.filter((item) => wanted.has(item.piece.pageId) && canImport(item))
    for (let i = available.length; i < wanted.size; i++) omit('noDisponibles')
    for (const { piece, scheduledAt } of available) {
      const caption = await client.pageCaption(piece.pageId)
      const targets = targetsFor(contentTypeOf(piece.formato), networksOf(piece.plataformas), accounts)
      try {
        const result = await save({ pageId: piece.pageId, title: piece.title, caption, scheduledAt, targets })
        if (result === 'created') summary.created++
        else if (result === 'updated') summary.updated++
        else omit(REASON[result]!)
      } catch {
        omit('errores')
      }
    }
    if (linkedDrafts && client.getPage) {
      const upcoming = new Set(pieces.filter((p) => p.upcoming).map((p) => p.piece.pageId))
      for (const draft of (await linkedDrafts()).filter((d) => !upcoming.has(d.pageId)).slice(0, MAX_DRAFT_CHECKS)) {
        // Si una no se puede leer (borrada, sin permiso) no frena el resultado de las demás.
        const page = await client.getPage(draft.pageId).catch(() => null)
        if (!page) continue
        const piece = readPiece(page)
        if (piece.date && !isPublished(piece.estado) && !isUpcoming(scheduledAtOf(piece.date, timezone), today, timezone)) {
          summary.pastDate.push(piece.title ?? draft.title ?? 'Pieza sin nombre')
        }
      }
    }
  } catch (failure) {
    summary.failure = failure
  }
  return summary
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function summaryText({ created, updated, omitted, reasons, pastDate = [] }: ImportCounts): string {
  const why = [
    reasons.noDisponibles && count(reasons.noDisponibles, 'ya no disponible', 'ya no disponibles'),
    reasons.sinCambios && `${reasons.sinCambios} sin cambios`,
    reasons.editadas && count(reasons.editadas, 'editada en Planner', 'editadas en Planner'),
    reasons.noBorrador && count(reasons.noBorrador, 'ya programada o publicada', 'ya programadas o publicadas'),
    reasons.errores && count(reasons.errores, 'con error al guardar', 'con error al guardar'),
  ].filter(Boolean)
  const main = `${count(created, 'nueva', 'nuevas')}, ${count(updated, 'actualizada', 'actualizadas')}, ${count(omitted, 'omitida', 'omitidas')}`
  const attention = pastDate.length ? ` Revisa ${count(pastDate.length, 'borrador', 'borradores')} con fecha pasada en Notion, aquí sigue la anterior: ${pastDate.join(', ')}.` : ''
  return `${main}${why.length ? ` (${why.join(', ')})` : ''}.${attention}`
}
