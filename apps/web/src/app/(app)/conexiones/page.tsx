import Link from 'next/link'
import { RefreshCw } from 'lucide-react'
import { Badge, BrandDot, buttonClass, Card, PageHeader } from '@/components/ui'
import { FallbackImg } from '@/components/ui/fallback-img'
import { NetworkIcon } from '@/components/ui/network-icon'
import type { Health } from '@/lib/connections/health'
import { loadConnections, type AccountRow, type AdAccountRow } from '@/lib/connections/queries'
import type { Network } from '@programador/publishers/rules'
import { cn } from '@/lib/ui/cn'

export const dynamic = 'force-dynamic'

const HEALTH: Record<Health, { label: string; tone: 'success' | 'active' | 'danger'; dot: string }> = {
  ok: { label: 'Bien', tone: 'success', dot: 'bg-success-text' },
  warn: { label: 'Ojo', tone: 'active', dot: 'bg-active-text' },
  bad: { label: 'Reconectar', tone: 'danger', dot: 'bg-danger-text' },
}

const Dot = ({ health }: { health: Health }) => <span aria-hidden className={cn('size-2 shrink-0 rounded-full', HEALTH[health].dot)} />

function Row({ thumb, title, meta, note, health, action }: { thumb?: React.ReactNode; title: React.ReactNode; meta: React.ReactNode; note: string | null; health: Health; action?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-row border border-line bg-surface px-3 py-2">
      {thumb && <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-ctrl bg-line">{thumb}</div>}
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex items-center gap-2 text-body text-fg"><Dot health={health} /><span className="truncate">{title}</span></div>
        <div className="mt-0.5 text-meta text-muted">{meta}</div>
        {note && <p className={cn('mt-1 text-meta', health === 'bad' ? 'text-danger-text' : 'text-active-text')}>{note}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Badge tone={HEALTH[health].tone}>{HEALTH[health].label}</Badge>
        {action}
      </div>
    </li>
  )
}

function AccountItem({ a }: { a: AccountRow }) {
  return (
    <Row
      thumb={<FallbackImg src={a.avatarUrl} className="size-full object-cover" fallback={<NetworkIcon network={a.network as Network} className="size-4" />} />}
      title={a.name}
      meta={<span className="inline-flex flex-wrap items-center gap-1.5"><NetworkIcon network={a.network as Network} className="size-3.5" />{[a.via && `vía ${a.via}`, a.expiry].filter(Boolean).join(' · ')}</span>}
      note={a.note}
      health={a.health}
      action={a.reconnect && a.reconnectPath ? (
        // Enlace normal (no Link): inicia el inicio de sesión y no debe precargarse.
        <a href={a.reconnectPath} className={buttonClass(a.health === 'bad' ? 'primary' : 'secondary', 'sm')}><RefreshCw aria-hidden />Reconectar</a>
      ) : undefined}
    />
  )
}

function AdItem({ a, brandId }: { a: AdAccountRow; brandId: string }) {
  return (
    <Row
      title={a.name}
      meta={`Cuenta publicitaria · ${a.expiry}`}
      note={a.note}
      health={a.health}
      action={a.reconnect ? <a href={`/api/oauth/meta/start?brandId=${brandId}`} className={buttonClass('primary', 'sm')}><RefreshCw aria-hidden />Reconectar</a> : undefined}
    />
  )
}

import { requireRole } from '@/lib/auth/server-role'
export default async function ConnectionsPage() {
  await requireRole(['admin'])
  const now = Date.now()
  const { brands, system } = await loadConnections(now)
  // Igual que el aviso de Hoy: cuentas, cuentas publicitarias y el worker.
  const pending = [...brands.flatMap((b) => [...b.accounts, ...b.adAccounts]), ...system.filter((s) => s.label === 'Worker')].filter((r) => r.health !== 'ok').length

  return (
    <div className="space-y-8">
      <PageHeader
        title="Conexiones"
        subtitle={pending ? `${pending} ${pending === 1 ? 'conexión necesita' : 'conexiones necesitan'} atención` : 'Todo conectado y funcionando'}
      />

      <section className="space-y-3">
        <h2 className="text-section text-fg">Sistema</h2>
        <Card className="divide-y divide-line rounded-[22px]">
          {system.map((s) => (
            <div key={s.label} className="flex items-center gap-3 px-4 py-2.5">
              <Dot health={s.health} />
              <span className="w-36 shrink-0 text-body text-fg">{s.label}</span>
              <span className={cn('min-w-0 flex-1 text-meta', s.health === 'ok' ? 'text-muted' : s.health === 'bad' ? 'text-danger-text' : 'text-active-text')}>{s.note}</span>
            </div>
          ))}
        </Card>
      </section>

      {brands.map((b) => (
        <section key={b.id} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <BrandDot color={b.color} size="md" />
            <h2 className="text-section text-fg">{b.name}</h2>
            <Badge tone={HEALTH[b.health].tone}>{b.health === 'ok' ? 'Todo bien' : b.health === 'warn' ? 'Revisar' : 'Hay que reconectar'}</Badge>
            <Link href={`/brands/${b.id}`} className="ml-auto text-control text-info-text hover:underline">Conectar otra cuenta</Link>
          </div>
          {b.accounts.length === 0 && b.adAccounts.length === 0 ? (
            <p className="rounded-row border border-dashed border-line-strong px-4 py-6 text-center text-body text-muted">Sin cuentas conectadas.</p>
          ) : (
            <ul className="space-y-2">
              {b.accounts.map((a) => <AccountItem key={a.id} a={a} />)}
              {b.adAccounts.map((a) => <AdItem key={a.id} a={a} brandId={b.id} />)}
            </ul>
          )}
          <p className="text-meta text-muted">
            Calendario de Notion: {b.notionLinked ? 'ligado' : <>sin ligar · <Link href={`/brands/${b.id}#notion`} className="text-info-text hover:underline">ligarlo</Link></>}
          </p>
        </section>
      ))}
    </div>
  )
}
