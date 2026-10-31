import { dayKeyInTz, shiftDay } from '@/lib/time'
import { contentTypeOf, isPublished, isUpcoming, networksOf, readPiece, scheduledAtOf, targetsFor, type DraftTarget, type NotionPage, type PieceAccount } from './mapping'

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
  reasons: { sinFecha: number; sinCambios: number; editadas: number; noBorrador: number; errores: number }
  /** Borradores cuya fecha en Notion pasó a ser anterior a hoy: aquí siguen con la fecha vieja. */
  pastDate?: string[]
}

export interface ImportSummary extends ImportCounts {
  pastDate: string[]
  /** Notion falló: los conteos son lo que alcanzó a guardarse. */
  failure?: unknown
}

interface Deps {
  client: {
    resolveDataSource(databaseId: string): Promise<string>
    queryPieces(dataSourceId: string, fromDay: string): Promise<NotionPage[]>
    pageCaption(pageId: string): Promise<string>
    getPage?(pageId: string): Promise<NotionPage>
  }
  /** Borradores por salir que vienen de Notion; una fecha movida al pasado ya no aparece en la consulta. */
  linkedDrafts?: () => Promise<{ pageId: string; title: string | null }[]>
  databaseId: string
  accounts: PieceAccount[]
  timezone: string
  now: Date
  save(draft: DraftInput): Promise<SaveResult>
}

const MAX_DRAFT_CHECKS = 30

const REASON: Partial<Record<SaveResult, keyof ImportCounts['reasons']>> = { unchanged: 'sinCambios', edited: 'editadas', not_draft: 'noBorrador' }

export async function importCalendar({ client, databaseId, accounts, timezone, now, save, linkedDrafts }: Deps): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, omitted: 0, reasons: { sinFecha: 0, sinCambios: 0, editadas: 0, noBorrador: 0, errores: 0 }, pastDate: [] }
  const omit = (reason: keyof ImportCounts['reasons']) => {
    summary.omitted++
    summary.reasons[reason]++
  }
  const today = dayKeyInTz(now.toISOString(), timezone)
  try {
    const dataSourceId = await client.resolveDataSource(databaseId)
    const upcoming = new Set<string>()
    // Un día de margen en la consulta: el corte exacto depende de la zona de la marca.
    for (const page of await client.queryPieces(dataSourceId, shiftDay(today, -1))) {
      const piece = readPiece(page)
      if (isPublished(piece.estado)) continue
      if (!piece.date) {
        omit('sinFecha')
        continue
      }
      const scheduledAt = scheduledAtOf(piece.date, timezone)
      if (!isUpcoming(scheduledAt, today, timezone)) continue
      upcoming.add(piece.pageId)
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
    reasons.sinFecha && `${reasons.sinFecha} sin fecha`,
    reasons.sinCambios && `${reasons.sinCambios} sin cambios`,
    reasons.editadas && count(reasons.editadas, 'editada en Planner', 'editadas en Planner'),
    reasons.noBorrador && count(reasons.noBorrador, 'ya programada o publicada', 'ya programadas o publicadas'),
    reasons.errores && count(reasons.errores, 'con error al guardar', 'con error al guardar'),
  ].filter(Boolean)
  const main = `${count(created, 'nueva', 'nuevas')}, ${count(updated, 'actualizada', 'actualizadas')}, ${count(omitted, 'omitida', 'omitidas')}`
  const attention = pastDate.length ? ` Revisa ${count(pastDate.length, 'borrador', 'borradores')} con fecha pasada en Notion, aquí sigue la anterior: ${pastDate.join(', ')}.` : ''
  return `${main}${why.length ? ` (${why.join(', ')})` : ''}.${attention}`
}
