import Link from 'next/link'
import { FileText, Plus } from 'lucide-react'
import { Badge, BrandDot, ButtonLink, EmptyState, Select, Input, Button } from '@/components/ui'
import { STATUS_LABEL, clientBalances, commission, pautaBalance, pautaStatus, totals, type Pauta, type PautaStatus } from '@/lib/pautas/calc'
import { loadPautas } from '@/lib/pautas/queries'
import { exactMoney } from '@/lib/planning/spend'
import { dayKeyInTz } from '@/lib/time'
import { cn } from '@/lib/ui/cn'
import type { Tone } from '@/lib/ui/tone'
import { Panel, PanelTitle } from '../estadisticas/parts'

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
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label={`Costo contra presupuesto de ${p.name}`} aria-valuenow={Math.min(100, share)} aria-valuemin={0} aria-valuemax={100}>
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
      <Link href={`/pautas/${p.id}`} className="group -mx-2 grid gap-x-4 gap-y-2 rounded-[14px] px-2 py-3 transition-colors hover:bg-line/30 sm:grid-cols-[minmax(0,1fr)_auto]">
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
            <dd className="text-body tabular-nums text-fg-2">{exactMoney(p.price, p.currency)}</dd>
          </div>
          <div>
            <dt className="text-meta text-muted">Costo</dt>
            <dd className="text-body font-medium tabular-nums text-fg">{exactMoney(p.cost, p.currency)}</dd>
          </div>
          <div>
            <dt className="text-meta text-muted">Comisión</dt>
            <dd className={cn('text-body font-medium tabular-nums', c !== null && c < 0 ? 'text-danger-text' : 'text-fg')}>{p.internal ? '—' : exactMoney(c, p.currency)}</dd>
            {!p.internal && balance !== 0 && <dd className={cn('text-meta tabular-nums', balance < 0 ? 'text-danger-text' : 'text-success-text')}>{balance > 0 ? '+' : ''}{exactMoney(balance, p.currency)} saldo</dd>}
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

  const keyOf = (p: Pauta) => p.brandId ?? `legacy:${p.client}`
  const live = shown.filter((p) => ['activa', 'pausada'].includes(pautaStatus(p, today)))
  const withBalance = clients.filter((c) => all.some((p) => keyOf(p) === c.key && !p.internal))
  // De cada peso cobrado, cuánto se quedó como comisión.
  const margin = t.charged > 0 ? Math.round((t.commission / t.charged) * 100) : null
  const picked = clients.find((c) => c.key === marca)
  const href = (over: { marca?: string }) => {
    const query = new URLSearchParams(Object.entries({ marca, mes, estado, ...over }).filter(([, v]) => v) as [string, string][]).toString()
    return query ? `/pautas?${query}` : '/pautas'
  }

  return (
    <div className="relative space-y-4" style={{ '--brand': picked?.color ?? 'var(--fl-pink)' } as React.CSSProperties}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-16 -z-10 h-72 md:-inset-x-4"
        style={{
          background: 'radial-gradient(56% 90% at 32% 0%, color-mix(in srgb, var(--brand) 14%, transparent), transparent 72%), radial-gradient(40% 78% at 82% 8%, color-mix(in srgb, var(--fl-yellow) 8%, transparent), transparent 72%)',
          maskImage: 'linear-gradient(to right, transparent 0%, black 16%, black 86%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 16%, black 86%, transparent 100%)',
        }}
      />

      <header className="relative flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">Lo que se cobra, lo que gastó y el saldo de cada cliente</p>
          <h1 className="mt-1 truncate text-[30px] font-semibold leading-tight tracking-[-0.02em] text-fg sm:text-[36px]">
            Pautas<span style={{ color: 'var(--brand)' }}>.</span>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/pautas/reporte"><FileText aria-hidden />Reporte</ButtonLink>
          <ButtonLink variant="primary" href="/pautas/nueva"><Plus aria-hidden />Nueva pauta</ButtonLink>
        </div>
      </header>

      <div className="relative space-y-2">
        <nav aria-label="Marca" className="flex gap-1.5 overflow-x-auto pb-1">
          <ButtonLink href={href({ marca: '' })} size="sm" variant={marca ? 'secondary' : 'primary'}>Todas</ButtonLink>
          {clients.map((c) => (
            <ButtonLink key={c.key} href={href({ marca: c.key })} size="sm" variant={marca === c.key ? 'primary' : 'secondary'}>
              {c.color && <BrandDot color={c.color} />}{c.name}
            </ButtonLink>
          ))}
        </nav>
        <form className="flex flex-wrap items-end gap-2" method="get">
          {marca && <input type="hidden" name="marca" value={marca} />}
          <Input inline type="month" name="mes" defaultValue={mes} aria-label="Mes de inicio" />
          <Select inline name="estado" defaultValue={estado} aria-label="Estado">
            <option value="">Todos los estados</option>
            {(Object.keys(STATUS_LABEL) as PautaStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </Select>
          <Button type="submit" size="sm">Filtrar</Button>
          {(marca || mes || estado) && <Link href="/pautas" className="text-meta text-muted hover:text-fg">Quitar filtros</Link>}
        </form>
      </div>

      <div className="relative grid grid-cols-2 gap-3.5 lg:grid-cols-12">
        <Panel aria-label="Comisión" className="col-span-2 lg:col-span-7" style={{ background: 'linear-gradient(180deg, color-mix(in srgb, var(--brand) 7%, transparent), transparent 60%), var(--surface)' }}>
          <PanelTitle aside={`${t.count} ${t.count === 1 ? 'pauta' : 'pautas'}`}>Comisión</PanelTitle>
          <p className={cn('mt-2 text-[44px] font-semibold leading-none tracking-[-0.04em] tabular-nums sm:text-[60px]', t.commission < 0 ? 'text-danger-text' : 'text-fg')}>{exactMoney(t.commission, 'MXN')}</p>
          <p className="mt-2.5 text-body text-muted">
            de <span className="tabular-nums text-fg-2">{exactMoney(t.charged, 'MXN')}</span> cobrado
            {margin !== null && <> · te quedas con <span className="tabular-nums text-fg-2">{margin} %</span> de cada peso</>}
          </p>
          {t.charged > 0 && t.commission >= 0 && (
            <>
              <div className="mt-5 flex h-3 gap-[3px] overflow-hidden rounded-full" aria-hidden>
                <span className="rounded-full" style={{ flex: Math.max(t.commission, 0.0001), background: 'var(--brand)' }} />
                <span className="rounded-full bg-line-strong" style={{ flex: Math.max(t.charged - t.commission, 0.0001) }} />
              </div>
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-meta text-muted">
                <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: 'var(--brand)' }} />Comisión</span>
                <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-line-strong" />Presupuesto de campañas {exactMoney(t.charged - t.commission, 'MXN')}</span>
              </p>
            </>
          )}
        </Panel>

        <div className="col-span-2 grid grid-cols-2 gap-3.5 lg:col-span-5 lg:grid-cols-1">
          <Panel className="p-4">
            <h2 className="text-[13.5px] font-medium text-fg-2">Costo en plataformas</h2>
            <p className="mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-fg sm:text-[30px]">{exactMoney(t.cost, 'MXN')}</p>
            <p className="mt-2 text-meta text-muted">Gasto interno: <span className="tabular-nums text-fg-2">{exactMoney(t.internal, 'MXN')}</span></p>
          </Panel>
          <Panel className={cn('p-4', t.unpaid > 0 && 'border-active-text/40 bg-active-soft')}>
            <h2 className={cn('text-[13.5px] font-medium', t.unpaid > 0 ? 'text-active-text' : 'text-fg-2')}>Por cobrar</h2>
            <p className={cn('mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.03em] tabular-nums sm:text-[30px]', t.unpaid > 0 ? 'text-active-text' : 'text-fg')}>{exactMoney(t.unpaid, 'MXN')}</p>
            <p className="mt-2 text-meta text-muted">{t.unpaid > 0 ? 'Pautas de clientes sin marcar como pagadas.' : 'Todo lo de este filtro está cobrado.'}</p>
          </Panel>
        </div>

        {live.length > 0 && (
          <Panel className="col-span-2 lg:col-span-12">
            <PanelTitle aside={`${live.length} ${live.length === 1 ? 'pauta' : 'pautas'}`}>Corriendo ahora</PanelTitle>
            <ul className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {live.map((p) => <LiveCard key={p.id} p={p} today={today} />)}
            </ul>
          </Panel>
        )}

        {withBalance.length > 0 && (
          <Panel className="col-span-2 lg:col-span-12">
            <PanelTitle aside="a favor (+) o por descontar (−) en la siguiente pauta">Saldo de cada cliente</PanelTitle>
            <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              {withBalance.map((c) => {
                const b = balances.get(c.key) ?? 0
                return (
                  <li key={c.key} className="min-w-0 rounded-[16px] bg-surface-2 p-3.5">
                    <p className="flex items-center gap-1.5 text-meta text-muted">{c.color && <BrandDot color={c.color} />}<span className="truncate">{c.name}</span></p>
                    <p className={cn('mt-1 text-[19px] font-semibold leading-tight tracking-[-0.02em] tabular-nums', b < 0 ? 'text-danger-text' : b > 0 ? 'text-success-text' : 'text-fg')}>{b > 0 ? '+' : ''}{exactMoney(b, 'MXN')}</p>
                    <p className="mt-0.5 text-meta text-muted">{b > 0 ? 'a su favor' : b < 0 ? 'se descuenta' : 'en ceros'}</p>
                  </li>
                )
              })}
            </ul>
          </Panel>
        )}

        <div className="col-span-2 lg:col-span-12">
          {all.length === 0 ? (
            <EmptyState
              title="Todavía no hay pautas"
              body="Cada pauta guarda lo que se le cobra a un cliente, lo que gastó la campaña y el saldo que se arrastra."
              action={<ButtonLink variant="primary" href="/pautas/nueva"><Plus aria-hidden />Crear la primera</ButtonLink>}
            />
          ) : shown.length === 0 ? (
            <EmptyState title="No hay pautas con estos filtros" body="Prueba con otro mes o estado." action={<ButtonLink href="/pautas">Quitar filtros</ButtonLink>} />
          ) : (
            <Panel className="py-3">
              <PanelTitle aside="de la más reciente a la más antigua">Todas las pautas</PanelTitle>
              <ul className="mt-2 divide-y divide-line">{shown.map((p) => <Row key={p.id} p={p} today={today} />)}</ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  )
}

const DAY_MS = 86_400_000

/** Pauta en curso: cuánto lleva gastado de su presupuesto y cuántos días le quedan. */
function LiveCard({ p, today }: { p: Pauta; today: string }) {
  const status = pautaStatus(p, today)
  const share = p.budget && p.cost !== null ? Math.round((p.cost / p.budget) * 100) : null
  const daysLeft = p.endsOn ? Math.round((Date.parse(p.endsOn) - Date.parse(today)) / DAY_MS) : null
  const tone = share === null ? 'var(--border-strong)' : share > 100 ? 'var(--danger-text)' : share >= 80 ? 'var(--active-text)' : (p.color ?? 'var(--fl-pink)')
  return (
    <li>
      <Link href={`/pautas/${p.id}`} className="block h-full rounded-[16px] bg-surface-2 p-3.5 transition-colors hover:bg-line/60">
        <p className="flex items-center gap-1.5 text-meta text-muted">
          {p.color && <BrandDot color={p.color} />}<span className="truncate">{p.client}</span>
          {status === 'pausada' && <Badge size="xs" tone="active">Pausada</Badge>}
          <span className="ml-auto shrink-0">{daysLeft === null ? 'sin fecha de fin' : daysLeft === 0 ? 'termina hoy' : `${daysLeft} ${daysLeft === 1 ? 'día' : 'días'} más`}</span>
        </p>
        <p className="mt-1 truncate text-[14px] font-medium text-fg">{p.name}</p>
        <p className="mt-2.5 flex items-baseline justify-between gap-2">
          <span className="text-[20px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-fg">{exactMoney(p.cost, p.currency)}</span>
          <span className="text-meta tabular-nums text-muted">{p.budget !== null ? `de ${exactMoney(p.budget, p.currency)}` : 'sin presupuesto'}{share !== null && ` · ${share} %`}</span>
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={`Costo contra presupuesto de ${p.name}`} aria-valuenow={Math.min(100, share ?? 0)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${Math.min(100, share ?? 0)}%`, background: tone }} />
        </div>
      </Link>
    </li>
  )
}
