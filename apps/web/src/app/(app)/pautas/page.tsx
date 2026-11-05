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

/** Costo contra presupuesto: rojo solo al pasarse; amarillo desde 80% mientras corre; gris si ya cerró en orden. */
function BudgetBar({ p, live }: { p: Pauta; live: boolean }) {
  if (p.budget === null || p.budget <= 0 || p.cost === null || p.cancelled) return null
  const share = Math.round((p.cost / p.budget) * 100)
  const over = share > 100
  const near = live && share >= 80
  const tone = over ? 'bg-danger-text' : near ? 'bg-active-text' : live ? 'bg-pink' : 'bg-line-strong'
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={`Costo contra presupuesto de ${p.name}`} aria-valuenow={Math.min(100, share)} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn('h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500', tone)} style={{ width: `${Math.min(100, share)}%` }} />
      </div>
      <span className={cn('w-10 text-right font-mono text-meta tabular-nums', over ? 'text-danger-text' : near ? 'text-active-text' : 'text-muted')}>{share}%</span>
    </div>
  )
}

function Row({ p, today }: { p: Pauta; today: string }) {
  const status = pautaStatus(p, today)
  const c = commission(p)
  const balance = pautaBalance(p)
  return (
    <li>
      <Link href={`/pautas/${p.id}`} className="group grid gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-line/30 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-1">
          <p className="break-words text-group text-fg group-hover:text-primary-text">{p.name}</p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-muted">
            <span className="inline-flex items-center gap-1">{p.color && <BrandDot color={p.color} />}{p.client}</span>
            <span className="font-mono tabular-nums">{shortDay(p.startsOn)} → {shortDay(p.endsOn)}</span>
            <Badge size="xs" tone={TONE[status]}>{STATUS_LABEL[status]}</Badge>
            <Badge size="xs">{p.platform === 'meta' ? 'Meta' : 'Google'}</Badge>
            {p.internal && <Badge size="xs">Interna</Badge>}
            {!p.internal && !p.cancelled && !p.imported && <Badge size="xs" tone={p.paid ? 'success' : 'active'}>{p.paid ? 'Pagada' : 'Por cobrar'}</Badge>}
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-x-4 text-right sm:min-w-[300px]">
          <div>
            <dt className="text-meta text-muted">{p.internal ? 'Planeado' : 'Precio'}</dt>
            <dd className="font-mono text-body tabular-nums text-fg-2">{exactMoney(p.price, p.currency)}</dd>
          </div>
          <div>
            <dt className="text-meta text-muted">Costo</dt>
            <dd className="font-mono text-body tabular-nums text-fg">{exactMoney(p.cost, p.currency)}</dd>
          </div>
          <div>
            <dt className="text-meta text-muted">Comisión</dt>
            <dd className={cn('font-mono text-body tabular-nums', c !== null && c < 0 ? 'text-danger-text' : 'text-fg')}>{p.internal ? '—' : exactMoney(c, p.currency)}</dd>
            {!p.internal && balance !== 0 && <dd className={cn('font-mono text-meta tabular-nums', balance < 0 ? 'text-danger-text' : 'text-success-text')}>{balance > 0 ? '+' : ''}{exactMoney(balance, p.currency)} saldo</dd>}
          </div>
        </dl>
        <div className="sm:col-span-2"><BudgetBar p={p} live={status === 'activa' || status === 'pausada'} /></div>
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

      <section aria-label="Totales" className="grid gap-px overflow-hidden rounded-row border border-line bg-line lg:grid-cols-[1.4fr_1fr_1fr]">
        <div className="space-y-1 bg-surface px-4 py-4">
          <p className="eyebrow">Comisión</p>
          <p className={cn('font-mono text-[28px] font-bold leading-none tabular-nums tracking-tight', t.commission < 0 ? 'text-danger-text' : 'text-fg')}>{exactMoney(t.commission, 'MXN')}</p>
          <p className="text-meta text-muted">de <span className="font-mono tabular-nums text-fg-2">{exactMoney(t.charged, 'MXN')}</span> cobrado en {t.count} {t.count === 1 ? 'pauta' : 'pautas'}</p>
        </div>
        <dl className="grid grid-cols-2 gap-3 bg-surface px-4 py-4 lg:grid-cols-1">
          <div>
            <dt className="text-meta text-muted">Costo en plataformas</dt>
            <dd className="font-mono text-stat tabular-nums text-fg">{exactMoney(t.cost, 'MXN')}</dd>
          </div>
          <div>
            <dt className="text-meta text-muted">Gasto interno</dt>
            <dd className="font-mono text-section tabular-nums text-fg-2">{exactMoney(t.internal, 'MXN')}</dd>
          </div>
        </dl>
        <div className={cn('space-y-1 px-4 py-4', t.unpaid > 0 ? 'bg-active-soft' : 'bg-surface')}>
          <p className={cn('text-meta', t.unpaid > 0 ? 'text-active-text' : 'text-muted')}>Por cobrar</p>
          <p className={cn('font-mono text-stat tabular-nums', t.unpaid > 0 ? 'text-active-text' : 'text-fg')}>{exactMoney(t.unpaid, 'MXN')}</p>
          <p className="text-meta text-muted">{t.unpaid > 0 ? 'Pautas de clientes sin marcar como pagadas.' : 'Todo lo de este filtro está cobrado.'}</p>
        </div>
      </section>

      <section className="space-y-1.5">
        <h2 className="eyebrow px-1">Saldo de cada cliente</h2>
        <div className="flex flex-wrap gap-2">
          {clients.filter((c) => all.some((p) => (p.brandId ?? `legacy:${p.client}`) === c.key && !p.internal)).map((c) => {
            const b = balances.get(c.key) ?? 0
            return (
              <span key={c.key} className="inline-flex items-center gap-1.5 rounded-badge border border-line px-2 py-1 text-meta text-fg-2">
                {c.color && <BrandDot color={c.color} />}{c.name}
                <span className={cn('font-mono tabular-nums', b < 0 ? 'text-danger-text' : b > 0 ? 'text-success-text' : 'text-fg')}>{exactMoney(b, 'MXN')}</span>
              </span>
            )
          })}
        </div>
        <p className="px-1 text-meta text-muted">Positivo: sobró y queda a favor del cliente. Negativo: se gastó de más y se descuenta de la siguiente pauta.</p>
      </section>

      {all.length === 0 ? (
        <EmptyState
          title="Todavía no hay pautas"
          body="Cada pauta guarda lo que se le cobra a un cliente, lo que gastó la campaña y el saldo que se arrastra."
          action={<ButtonLink variant="primary" href="/pautas/nueva"><Plus aria-hidden />Crear la primera</ButtonLink>}
        />
      ) : shown.length === 0 ? (
        <EmptyState title="No hay pautas con estos filtros" body="Prueba con otro mes o estado." action={<ButtonLink href="/pautas">Quitar filtros</ButtonLink>} />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">{shown.map((p) => <Row key={p.id} p={p} today={today} />)}</ul>
        </Card>
      )}
    </div>
  )
}
