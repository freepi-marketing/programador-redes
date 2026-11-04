import { inPeriod, reportCsv } from '@/lib/pautas/calc'
import { loadPautas } from '@/lib/pautas/queries'

const DAY = /^\d{4}-\d{2}-\d{2}$/

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const from = params.get('de') ?? ''
  const to = params.get('a') ?? ''
  if (!DAY.test(from) || !DAY.test(to)) return new Response('Periodo inválido', { status: 400 })
  // RLS: fuera del equipo no hay filas.
  const rows = inPeriod(await loadPautas(), from, to).sort((x, y) => (x.startsOn ?? '').localeCompare(y.startsOn ?? ''))
  return new Response(reportCsv(rows), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="pautas-${from}-a-${to}.csv"` },
  })
}
