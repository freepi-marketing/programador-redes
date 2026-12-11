import { Download, FileText } from 'lucide-react'
import { Button, ButtonLink, Card, Input, PageHeader, Segmented } from '@/components/ui'
import { commission, defaultPeriod, inPeriod, pautaBalance, type Pauta } from '@/lib/pautas/calc'
import { loadPautas } from '@/lib/pautas/queries'
import { exactMoney } from '@/lib/planning/spend'
import { dayKeyInTz } from '@/lib/time'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const shortDay = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—')

function recentQuarters(today: string): { label: string; from: string; to: string }[] {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  let q = Math.floor((month - 1) / 3) // 0..3
  let y = year
  const list: { label: string; from: string; to: string }[] = []
  for (let i = 0; i < 4; i++) {
    const startMonth = q * 3 + 1
    const endMonth = startMonth + 2
    const lastDay = new Date(Date.UTC(y, endMonth, 0)).getUTCDate()
    const pad = (n: number) => String(n).padStart(2, '0')
    list.unshift({
      label: `T${q + 1} ${y}`,
      from: `${y}-${pad(startMonth)}-01`,
      to: `${y}-${pad(endMonth)}-${pad(lastDay)}`,
    })
    q--
    if (q < 0) {
      q = 3
      y--
    }
  }
  return list
}

function Table({ rows, internal }: { rows: Pauta[]; internal: boolean }) {
  const total = rows.reduce((t, p) => t + ((internal ? p.cost : commission(p)) ?? 0), 0)
  const totalSaldo = internal ? 0 : rows.reduce((t, p) => t + pautaBalance(p), 0)
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-left text-body">
        <thead className="text-meta text-muted">
          <tr className="border-b border-line">
            <th className="px-3 py-2 font-normal">Pauta</th>
            <th className="px-3 py-2 font-normal">Marca</th>
            <th className="px-3 py-2 font-normal">Inicio</th>
            <th className="px-3 py-2 font-normal">Fin</th>
            {!internal && <th className="px-3 py-2 text-right font-normal">Precio</th>}
            <th className="px-3 py-2 text-right font-normal">Costo</th>
            {!internal && <th className="px-3 py-2 text-right font-normal">Comisión</th>}
            {!internal && <th className="px-3 py-2 text-right font-normal">Saldo</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const bal = pautaBalance(p)
            return (
              <tr key={p.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2 text-fg">{p.name}</td>
                <td className="px-3 py-2 text-fg-2">{p.client}</td>
                <td className="px-3 py-2 font-mono text-fg-2">{shortDay(p.startsOn)}</td>
                <td className="px-3 py-2 font-mono text-fg-2">{shortDay(p.endsOn)}</td>
                {!internal && <td className="px-3 py-2 text-right font-mono">{exactMoney(p.price, p.currency)}</td>}
                <td className="px-3 py-2 text-right font-mono">{exactMoney(p.cost, p.currency)}</td>
                {!internal && <td className="px-3 py-2 text-right font-mono">{exactMoney(commission(p), p.currency)}</td>}
                {!internal && (
                  <td className="px-3 py-2 text-right font-mono text-fg-2">
                    {p.budget === null || p.cost === null ? '—' : `${bal > 0 ? '+' : ''}${exactMoney(bal, p.currency)}`}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={internal ? 4 : 6} className="px-3 py-2 text-right text-meta text-muted">{internal ? 'Total costo interno' : 'Total de comisiones'}</td>
            <td className="px-3 py-2 text-right font-mono text-fg">{exactMoney(total, 'MXN')}</td>
            {!internal && <td className="px-3 py-2 text-right font-mono text-fg-2">{`${totalSaldo > 0 ? '+' : ''}${exactMoney(totalSaldo, 'MXN')}`}</td>}
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export default async function ReportePage({ searchParams }: { searchParams: Promise<{ de?: string; a?: string }> }) {
  const { de, a } = await searchParams
  const today = dayKeyInTz(new Date().toISOString(), 'America/Mexico_City')
  const fallback = defaultPeriod(today)
  const from = de && DAY.test(de) ? de : fallback.from
  const to = a && DAY.test(a) ? a : fallback.to
  const rows = inPeriod(await loadPautas(), from, to).sort((x, y) => (x.startsOn ?? '').localeCompare(y.startsOn ?? ''))
  const clients = rows.filter((p) => !p.internal)
  const internal = rows.filter((p) => p.internal)

  const quarters = recentQuarters(today)

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ href: '/pautas', label: 'Pautas' }}
        title="Reporte de pautas"
        subtitle="Pautas que empezaron en el periodo, sin canceladas"
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/pautas/reporte/pdf?de=${from}&a=${to}`} variant="primary">
              <FileText aria-hidden />Descargar PDF
            </ButtonLink>
            <ButtonLink href={`/pautas/reporte/csv?de=${from}&a=${to}`} variant="secondary">
              <Download aria-hidden />CSV
            </ButtonLink>
          </div>
        }
      />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form className="flex flex-wrap items-end gap-2" method="get">
          <label className="space-y-1 text-meta text-muted">De<Input type="date" name="de" defaultValue={from} /></label>
          <label className="space-y-1 text-meta text-muted">Hasta<Input type="date" name="a" defaultValue={to} /></label>
          <Button type="submit" size="sm">Ver</Button>
        </form>
        <Segmented
          items={quarters.map((q) => ({
            label: q.label,
            href: `/pautas/reporte?de=${q.from}&a=${q.to}`,
            active: from === q.from && to === q.to,
          }))}
        />
      </div>
      <section className="space-y-2">
        <h2 className="eyebrow px-1">Campañas para clientes</h2>
        <Card className="overflow-hidden">{clients.length ? <Table rows={clients} internal={false} /> : <p className="px-3 py-3 text-meta text-muted">Sin pautas de clientes en el periodo.</p>}</Card>
      </section>
      <section className="space-y-2">
        <h2 className="eyebrow px-1">Campañas internas</h2>
        <Card className="overflow-hidden">{internal.length ? <Table rows={internal} internal /> : <p className="px-3 py-3 text-meta text-muted">Sin pautas internas en el periodo.</p>}</Card>
      </section>
    </div>
  )
}
