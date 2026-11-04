import { Download } from 'lucide-react'
import { Button, ButtonLink, Card, Input, PageHeader } from '@/components/ui'
import { commission, defaultPeriod, inPeriod, type Pauta } from '@/lib/pautas/calc'
import { loadPautas } from '@/lib/pautas/queries'
import { exactMoney } from '@/lib/planning/spend'
import { dayKeyInTz } from '@/lib/time'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const shortDay = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—')

function Table({ rows, internal }: { rows: Pauta[]; internal: boolean }) {
  const total = rows.reduce((t, p) => t + ((internal ? p.cost : commission(p)) ?? 0), 0)
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-body">
        <thead className="text-meta text-muted">
          <tr className="border-b border-line">
            <th className="px-3 py-2 font-normal">Pauta</th>
            <th className="px-3 py-2 font-normal">Marca</th>
            <th className="px-3 py-2 font-normal">Inicio</th>
            <th className="px-3 py-2 font-normal">Fin</th>
            {!internal && <th className="px-3 py-2 text-right font-normal">Precio</th>}
            <th className="px-3 py-2 text-right font-normal">Costo</th>
            {!internal && <th className="px-3 py-2 text-right font-normal">Comisión</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="border-b border-line last:border-0">
              <td className="px-3 py-2 text-fg">{p.name}</td>
              <td className="px-3 py-2 text-fg-2">{p.client}</td>
              <td className="px-3 py-2 font-mono text-fg-2">{shortDay(p.startsOn)}</td>
              <td className="px-3 py-2 font-mono text-fg-2">{shortDay(p.endsOn)}</td>
              {!internal && <td className="px-3 py-2 text-right font-mono">{exactMoney(p.price, p.currency)}</td>}
              <td className="px-3 py-2 text-right font-mono">{exactMoney(p.cost, p.currency)}</td>
              {!internal && <td className="px-3 py-2 text-right font-mono">{exactMoney(commission(p), p.currency)}</td>}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={internal ? 4 : 6} className="px-3 py-2 text-right text-meta text-muted">{internal ? 'Total costo interno' : 'Total de comisiones'}</td>
            <td className="px-3 py-2 text-right font-mono text-fg">{exactMoney(total, 'MXN')}</td>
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

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ href: '/pautas', label: 'Pautas' }}
        title="Reporte de pautas"
        subtitle="Pautas que empezaron en el periodo, sin canceladas"
        actions={<ButtonLink href={`/pautas/reporte/csv?de=${from}&a=${to}`}><Download aria-hidden />Descargar CSV</ButtonLink>}
      />
      <form className="flex flex-wrap items-end gap-2" method="get">
        <label className="space-y-1 text-meta text-muted">De<Input type="date" name="de" defaultValue={from} /></label>
        <label className="space-y-1 text-meta text-muted">Hasta<Input type="date" name="a" defaultValue={to} /></label>
        <Button type="submit" size="sm">Ver</Button>
      </form>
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
