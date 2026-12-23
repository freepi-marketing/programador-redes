import { Plus } from 'lucide-react'
import { Badge, BrandDot, ButtonLink, Card, EmptyState, PageHeader, Segmented } from '@/components/ui'
import { requireRole } from '@/lib/auth/server-role'
import { loadBrevoStats } from '@/lib/brevo/service'
import { loadBrands } from '@/lib/posts/queries'
import { createClient } from '@/lib/supabase/server'
import { TEAM_TZ } from '@/lib/time'
import { cn } from '@/lib/ui/cn'

type Params = { marca?: string; periodo?: string }

const fmtNum = new Intl.NumberFormat('es-MX')
const fmtDate = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TEAM_TZ })

function pct(part: number, total: number): string {
  if (total <= 0) return '0%'
  return `${Math.round((part / total) * 1000) / 10}%`
}

export default async function EmailStatsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireRole(['admin', 'community'])
  const params = await searchParams
  const brands = await loadBrands()
  const brand = brands.find((b) => b.id === params.marca) ?? null
  const days = params.periodo === '90' ? 90 : params.periodo === 'todo' ? null : 30

  const href = (over: Partial<Params>) => {
    const values: Params = {
      marca: brand?.id,
      periodo: days === 90 ? '90' : days === null ? 'todo' : undefined,
      ...over,
    }
    const query = new URLSearchParams(Object.entries(values).filter(([, v]) => v) as [string, string][]).toString()
    return query ? `/estadisticas/email?${query}` : '/estadisticas/email'
  }

  const supabase = await createClient()
  const { accounts, drafts, scheduled, sent } = await loadBrevoStats(supabase, { brandId: brand?.id ?? null, days })
  const brandById = new Map(brands.map((b) => [b.id, b]))

  const totalSent = sent.reduce((s, c) => s + c.sent_count, 0)
  const totalDelivered = sent.reduce((s, c) => s + (c.delivered_count || c.sent_count), 0)
  const totalRealOpens = sent.reduce((s, c) => s + c.trackable_views, 0)
  const totalClicks = sent.reduce((s, c) => s + c.unique_clicks, 0)
  const totalBounces = sent.reduce((s, c) => s + c.hard_bounces + c.soft_bounces, 0)
  const totalUnsubs = sent.reduce((s, c) => s + c.unsubscriptions, 0)
  const totalContacts = accounts.reduce((s, a) => s + (a.total_contacts ?? 0), 0)

  const tabs = (
    <Segmented
      items={[
        { label: 'Redes', href: '/estadisticas', active: false },
        { label: 'Anuncios', href: '/estadisticas?tab=anuncios', active: false },
        { label: 'Email (Brevo)', href: '/estadisticas/email', active: true },
      ]}
    />
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title="Estadísticas"
        subtitle="Email marketing (Brevo) · aperturas reales sin Apple MPP y clics únicos"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {accounts.some((a) => a.status === 'active') && (
              <ButtonLink href={brand ? `/estadisticas/email/nueva?marca=${brand.id}` : '/estadisticas/email/nueva'} variant="primary">
                <Plus aria-hidden />Nueva campaña
              </ButtonLink>
            )}
            {tabs}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          items={[
            { label: '30 días', href: href({ periodo: undefined }), active: days === 30 },
            { label: '90 días', href: href({ periodo: '90' }), active: days === 90 },
            { label: 'Todo', href: href({ periodo: 'todo' }), active: days === null },
          ]}
        />
        <span aria-hidden className="h-5 w-px shrink-0 bg-line" />
        <nav aria-label="Marca" className="flex flex-wrap gap-1.5">
          <ButtonLink href={href({ marca: undefined })} size="sm" variant="secondary" className={cn(!brand && 'border-pink/50 bg-primary-soft text-primary-text')}>
            Todas
          </ButtonLink>
          {brands.map((b) => (
            <ButtonLink key={b.id} href={href({ marca: b.id })} size="sm" variant="secondary" className={cn(brand?.id === b.id && 'border-pink/50 bg-primary-soft text-primary-text')}>
              <BrandDot color={b.color} />{b.name}
            </ButtonLink>
          ))}
        </nav>
      </div>

      {accounts.length === 0 ? (
        <EmptyState
          title="No hay cuentas de Brevo conectadas"
          body="Conecta tu API Key v3 de Brevo desde Marcas → elige una marca → Email marketing (Brevo)."
          action={<ButtonLink href="/brands">Ir a Marcas</ButtonLink>}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card className="rounded-[24px] p-4">
              <p className="text-meta text-muted">Correos enviados</p>
              <p className="font-display mt-1.5 truncate text-[20px] font-semibold tabular-nums text-fg">{fmtNum.format(totalSent)}</p>
              <p className="text-badge text-muted">{sent.length} campañas</p>
            </Card>
            <Card className="rounded-[24px] p-4">
              <p className="text-meta text-muted">Apertura real (sin Apple)</p>
              <p className="font-display mt-1.5 truncate text-[20px] font-semibold tabular-nums text-fg">{pct(totalRealOpens, totalDelivered)}</p>
              <p className="text-badge text-muted">{fmtNum.format(totalRealOpens)} aperturas rastreadas</p>
            </Card>
            <Card className="rounded-[24px] p-4">
              <p className="text-meta text-muted">Clics únicos</p>
              <p className="font-display mt-1.5 truncate text-[20px] font-semibold tabular-nums text-fg">{pct(totalClicks, totalDelivered)}</p>
              <p className="text-badge text-muted">{fmtNum.format(totalClicks)} clics</p>
            </Card>
            <Card className="rounded-[24px] p-4">
              <p className="text-meta text-muted">Rebotes y bajas</p>
              <p className="font-display mt-1.5 truncate text-[20px] font-semibold tabular-nums text-fg">{fmtNum.format(totalBounces)}</p>
              <p className="text-badge text-muted">{pct(totalBounces, totalSent)} rebotes · {fmtNum.format(totalUnsubs)} bajas</p>
            </Card>
            <Card className="rounded-[24px] p-4">
              <p className="text-meta text-muted">Audiencia total</p>
              <p className="font-display mt-1.5 truncate text-[20px] font-semibold tabular-nums text-fg">{fmtNum.format(totalContacts)}</p>
              <p className="text-badge text-muted">{accounts.length} {accounts.length === 1 ? 'cuenta' : 'cuentas'}</p>
            </Card>
          </div>

          <section className="space-y-2">
            <h2 className="eyebrow px-1">Campañas programadas ({scheduled.length})</h2>
            <Card className="rounded-[22px] p-4">
              {scheduled.length === 0 ? (
                <p className="text-meta text-muted">No hay campañas programadas en Brevo en este momento.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {scheduled.map((c) => {
                    const b = brandById.get(c.brand_id)
                    return (
                      <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="font-medium text-fg">{c.name}</p>
                          <p className="text-meta text-muted">
                            {b && <span className="mr-2 inline-flex items-center gap-1"><BrandDot color={b.color} />{b.name}</span>}
                            {c.subject}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge tone="info" size="xs">{c.status === 'inProcess' ? 'Enviando' : 'Programada'}</Badge>
                          <span className="font-mono text-meta text-fg-2">
                            {c.scheduled_at ? fmtDate.format(new Date(c.scheduled_at)) : 'Sin fecha'}
                          </span>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>
          </section>

          {drafts.length > 0 && (
            <section className="space-y-2">
              <h2 className="eyebrow px-1">Borradores en Brevo ({drafts.length})</h2>
              <Card className="rounded-[22px] p-4">
                <ul className="divide-y divide-line">
                  {drafts.map((c) => {
                    const b = brandById.get(c.brand_id)
                    return (
                      <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="font-medium text-fg">{c.name}</p>
                          <p className="text-meta text-muted">
                            {b && <span className="mr-2 inline-flex items-center gap-1"><BrandDot color={b.color} />{b.name}</span>}
                            {c.subject}
                          </p>
                        </div>
                        <Badge tone="neutral" size="xs">Borrador</Badge>
                      </li>
                    )
                  })}
                </ul>
              </Card>
            </section>
          )}

          <section className="space-y-2">
            <h2 className="eyebrow px-1">Campañas enviadas ({sent.length})</h2>
            <Card className="overflow-hidden rounded-[22px]">
              {sent.length === 0 ? (
                <p className="px-4 py-4 text-meta text-muted">Sin campañas enviadas en este periodo.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-body">
                    <thead className="text-meta text-muted">
                      <tr className="border-b border-line">
                        <th className="px-3 py-2.5 font-normal">Campaña</th>
                        <th className="px-3 py-2.5 font-normal">Marca</th>
                        <th className="px-3 py-2.5 font-normal">Enviada</th>
                        <th className="px-3 py-2.5 text-right font-normal">Enviados</th>
                        <th className="px-3 py-2.5 text-right font-normal">Ap. reales (sin Apple)</th>
                        <th className="px-3 py-2.5 text-right font-normal">Clics únicos</th>
                        <th className="px-3 py-2.5 text-right font-normal">Rebotes</th>
                        <th className="px-3 py-2.5 text-right font-normal">Bajas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sent.map((c) => {
                        const b = brandById.get(c.brand_id)
                        const base = c.delivered_count || c.sent_count
                        const bounces = c.hard_bounces + c.soft_bounces
                        const openPct = c.trackable_views_rate !== null ? `${c.trackable_views_rate}%` : pct(c.trackable_views, base)
                        return (
                          <tr key={c.id} className="border-b border-line last:border-0">
                            <td className="px-3 py-2.5">
                              <p className="font-medium text-fg">{c.name}</p>
                              {c.subject && <p className="line-clamp-1 text-meta text-muted">{c.subject}</p>}
                            </td>
                            <td className="px-3 py-2.5 text-fg-2">
                              {b ? <span className="inline-flex items-center gap-1"><BrandDot color={b.color} />{b.name}</span> : '—'}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-meta text-fg-2">
                              {c.sent_at ? fmtDate.format(new Date(c.sent_at)) : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtNum.format(c.sent_count)}</td>
                            <td className="px-3 py-2.5 text-right font-mono text-fg">
                              {fmtNum.format(c.trackable_views)} <span className="text-muted">({openPct})</span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-fg">
                              {fmtNum.format(c.unique_clicks)} <span className="text-muted">({pct(c.unique_clicks, base)})</span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-fg-2">{fmtNum.format(bounces)}</td>
                            <td className="px-3 py-2.5 text-right font-mono text-fg-2">{fmtNum.format(c.unsubscriptions)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </section>
        </>
      )}
    </div>
  )
}
