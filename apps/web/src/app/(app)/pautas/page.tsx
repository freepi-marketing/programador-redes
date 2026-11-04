import Link from 'next/link'
import { FileText, Plus } from 'lucide-react'
import { Badge, BrandDot, ButtonLink, Card, EmptyState, PageHeader, Select, Input, Button } from '@/components/ui'
import { STATUS_LABEL, clientBalances, commission, pautaBalance, pautaStatus, totals, type Pauta, type PautaStatus } from '@/lib/pautas/calc'
import { loadPautas } from '@/lib/pautas/queries'
import { exactMoney } from '@/lib/planning/spend'
import { dayKeyInTz } from '@/lib/time'
import { cn } from '@/lib/ui/cn'
import type { Tone } from '@/lib/ui/tone'

const TEAM_TZ = 'America/Mexico_City'
const TONE: Record<PautaStatus, Tone> = { activa: 'success', por_activar: 'info', pausada: 'active', concluida: 'neutral', cancelada: 'danger', sin_fecha: 'neutral' }
const shortDay = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '—')

function Row({ p, today }: { p: Pauta; today: string }) {
  const status = pautaStatus(p, today)
  const share = p.budget && p.cost !== null ? Math.round((p.cost / p.budget) * 100) : null
  const c = commission(p)
  const balance = pautaBalance(p)
  return (
    <li>
      <Link href={`/pautas/${p.id}`} className="block space-y-1.5 px-3 py-2.5 hover:bg-line/30">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="min-w-0 break-words text-body text-fg">{p.name}</p>
          <span className="flex flex-wrap items-center gap-1.5">
            {p.internal && <Badge size="xs">Interna</Badge>}
            <Badge size="xs">{p.platform === 'meta' ? 'Meta' : 'Google'}</Badge>
            <Badge size="xs" tone={TONE[status]}>{STATUS_LABEL[status]}</Badge>
            {!p.internal && !p.cancelled && !p.imported && <Badge size="xs" tone={p.paid ? 'success' : 'active'}>{p.paid ? 'Pagada' : 'Por cobrar'}</Badge>}
          </span>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-meta text-muted">
          <span className="inline-flex items-center gap-1">{p.color && <BrandDot color={p.color} />}{p.client}</span>
          <span className="font-mono">{shortDay(p.startsOn)} → {shortDay(p.endsOn)}</span>
          {!p.internal && <span>Precio {exactMoney(p.price, p.currency)}</span>}
          <span>Costo {exactMoney(p.cost, p.currency)}{p.budget !== null && ` de ${exactMoney(p.budget, p.currency)}`}</span>
          {c !== null && <span className={cn(c < 0 && 'text-danger-text')}>Comisión {exactMoney(c, p.currency)}</span>}
          {!p.internal && balance !== 0 && <span className={balance < 0 ? 'text-danger-text' : 'text-success-text'}>Saldo {exactMoney(balance, p.currency)}</span>}
        </p>
        {share !== null && !p.cancelled && (
          <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={`Costo contra presupuesto de ${p.name}`} aria-valuenow={Math.min(100, share)} aria-valuemin={0} aria-valuemax={100}>
            <div className={cn('h-full', share >= 100 ? 'bg-danger-text' : 'bg-pink')} style={{ width: `${Math.min(100, share)}%` }} />
          </div>
        )}
      </Link>
    </li>
  )
}

export default async function PautasPage({ searchParams }: { searchParams: Promise<{ marca?: string; mes?: string; estado?: string }> }) {
  const { marca = '', mes = '', estado = '' } = await searchParams
  const all = await loadPautas()
  const today = dayKeyInTz(new Date().toISOString(), TEAM_TZ)
  const clients = [...new Map(all.map((p) => [p.brandId ?? `legacy:${p.client}`, { key: p.brandId ?? `legacy:${p.client}`, name: p.client, color: p.color }])).values()]
  const shown = all.filter((p) =>
    (!marca || (p.brandId ?? `legacy:${p.client}`) === marca) &&
    (!mes || p.startsOn?.startsWith(mes)) &&
    (!estado || pautaStatus(p, today) === estado))
  const t = totals(shown)
  const balances = clientBalances(all)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pautas"
        subtitle="Lo que se cobra por cada campaña, lo que gastó y el saldo de cada cliente"
        actions={<>
          <ButtonLink href="/pautas/reporte"><FileText aria-hidden />Reporte</ButtonLink>
          <ButtonLink variant="primary" href="/pautas/nueva"><Plus aria-hidden />Nueva pauta</ButtonLink>
        </>}
      />

      <form className="flex flex-wrap items-end gap-2" method="get">
        <Select inline name="marca" defaultValue={marca} aria-label="Marca">
          <option value="">Todas las marcas</option>
          {clients.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </Select>
        <Input inline type="month" name="mes" defaultValue={mes} aria-label="Mes de inicio" />
        <Select inline name="estado" defaultValue={estado} aria-label="Estado">
          <option value="">Todos los estados</option>
          {(Object.keys(STATUS_LABEL) as PautaStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </Select>
        <Button type="submit" size="sm">Filtrar</Button>
        {(marca || mes || estado) && <Link href="/pautas" className="text-meta text-muted hover:text-fg">Quitar filtros</Link>}
      </form>

      <Card className="grid grid-cols-2 gap-x-3 gap-y-2 px-3 py-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {([
          ['Pautas', String(t.count)],
          ['Cobrado', exactMoney(t.charged, 'MXN')],
          ['Costo', exactMoney(t.cost, 'MXN')],
          ['Comisión', exactMoney(t.commission, 'MXN')],
          ['Gasto interno', exactMoney(t.internal, 'MXN')],
          ['Por cobrar', exactMoney(t.unpaid, 'MXN')],
        ] as const).map(([label, value]) => (
          <div key={label} className="min-w-0">
            <p className="truncate text-meta text-muted">{label}</p>
            <p className="text-group text-fg">{value}</p>
          </div>
        ))}
      </Card>

      <section className="space-y-1.5">
        <h2 className="eyebrow px-1">Saldo de cada cliente</h2>
        <div className="flex flex-wrap gap-2">
          {clients.filter((c) => all.some((p) => (p.brandId ?? `legacy:${p.client}`) === c.key && !p.internal)).map((c) => {
            const b = balances.get(c.key) ?? 0
            return (
              <span key={c.key} className="inline-flex items-center gap-1.5 rounded-badge border border-line px-2 py-1 text-meta text-fg-2">
                {c.color && <BrandDot color={c.color} />}{c.name}
                <span className={cn('font-mono', b < 0 ? 'text-danger-text' : b > 0 ? 'text-success-text' : 'text-fg')}>{exactMoney(b, 'MXN')}</span>
              </span>
            )
          })}
        </div>
        <p className="px-1 text-meta text-muted">Positivo: sobró y queda a favor del cliente. Negativo: se gastó de más y se descuenta de la siguiente pauta.</p>
      </section>

      {shown.length === 0 ? (
        <EmptyState title="No hay pautas con estos filtros" />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">{shown.map((p) => <Row key={p.id} p={p} today={today} />)}</ul>
        </Card>
      )}
    </div>
  )
}
