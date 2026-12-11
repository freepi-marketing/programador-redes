import { inPeriod } from '@/lib/pautas/calc'
import { loadPautas } from '@/lib/pautas/queries'
import { buildQuarterlyReportPdf } from '@/lib/pautas/report-pdf'

const DAY = /^\d{4}-\d{2}-\d{2}$/

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const from = params.get('de') ?? ''
  const to = params.get('a') ?? ''
  if (!DAY.test(from) || !DAY.test(to)) return new Response('Periodo inválido', { status: 400 })
  // RLS: fuera del equipo no hay filas.
  const rows = inPeriod(await loadPautas(), from, to).sort((x, y) => (x.startsOn ?? '').localeCompare(y.startsOn ?? ''))
  const bytes = await buildQuarterlyReportPdf({ from, to, rows })
  const disposition = params.get('ver') === '1' ? 'inline' : 'attachment'
  return new Response(Buffer.from(bytes), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `${disposition}; filename="reporte-trimestral-${from}-a-${to}.pdf"`,
      'cache-control': 'no-store',
    },
  })
}
