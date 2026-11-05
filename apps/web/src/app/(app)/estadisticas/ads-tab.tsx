import Link from 'next/link'
import { BrandDot, ButtonLink, Card, EmptyState, Notice, Segmented } from '@/components/ui'
import { loadAdSpend, loadAdStats, type AdStatsRow } from '@/lib/planning/queries'
import { buildSpendView } from '@/lib/planning/spend'
import { accountState, adRunsInPeriod, costPerResult, money, moneyOrDash, plannedToDate, RESULT_LABEL, resultFor, spendShare, summarizeAds, timeAgo } from '@/lib/planning/results'
import { formatCount, PERIODS } from '@/lib/stats/summary'
import { dayKeyInTz, TEAM_TZ } from '@/lib/time'
import { SpendSection } from './spend-section'
import { Stat } from './stat'

type Brand = { id: string; name: string; color: string; timezone: string }

export async function AdsTab({ brands, brand, days, now, brandHref, periodHref }: {
  brands: Brand[]
  brand: Brand | null
  days: number
  now: number
  brandHref: (id: string | undefined) => string
  periodHref: (days: number) => string
}) {
  const [{ accounts, ads }, spendData] = await Promise.all([loadAdStats(), loadAdSpend()])
  if (!accounts.length && !ads.length) {
    return (
      <EmptyState
        title="Conecta tus cuentas publicitarias"
        body="Aquí verás el gasto contra lo planeado, los resultados y el costo por resultado de cada anuncio."
        action={<ButtonLink href="/brands">Ir a Marcas</ButtonLink>}
      />
    )
  }

  const nowDate = new Date(now)
  const nowIso = nowDate.toISOString()
  const spendView = buildSpendView(spendData, nowIso, brand?.id ?? null)
  const todayOf = (brandId: string) => dayKeyInTz(nowIso, brands.find((b) => b.id === brandId)?.timezone ?? TEAM_TZ)
  const ofBrand = ads.filter((a) => !brand || a.brandId === brand.id)
  const visible = ofBrand
    .filter((a) => adRunsInPeriod(a, days, todayOf(a.brandId)))
    .map((a) => ({ ...a, today: todayOf(a.brandId) }))
  const summary = summarizeAds(visible)
  const share = spendShare(summary.spend, summary.planned, summary.currency)
  const toReconnect = accounts.filter((a) => (!brand || a.brand_id === brand.id) && accountState({ status: a.status, tokenExpiresAt: a.token_expires_at }, nowDate).label === 'Reconectar')
  const foreign = summary.currency !== null && summary.currency !== 'MXN'

  return (
    <>
      <div className="space-y-2">
        <nav aria-label="Marca" className="flex gap-1.5 overflow-x-auto pb-1">
          <ButtonLink href={brandHref(undefined)} size="sm" variant={brand ? 'secondary' : 'primary'}>Todas</ButtonLink>
          {brands.map((b) => (
            <ButtonLink key={b.id} href={brandHref(b.id)} size="sm" variant={brand?.id === b.id ? 'primary' : 'secondary'}>
              <BrandDot color={b.color} />{b.name}
            </ButtonLink>
          ))}
        </nav>
        <Segmented items={PERIODS.map((p) => ({ label: `${p} días`, href: periodHref(p), active: days === p }))} />
      </div>

      {toReconnect.length > 0 && (
        <Notice>Reconecta {toReconnect.map((a) => a.name).join(', ')} desde su marca para seguir viendo resultados.</Notice>
      )}

      <SpendSection accounts={spendView} brands={brands} now={nowDate} />

      {!ofBrand.length ? (
        <EmptyState
          title="Sin anuncios ligados"
          body="Abre un anuncio en el calendario y elige su cuenta publicitaria y su campaña de Meta."
          action={<ButtonLink href="/calendar">Ir al calendario</ButtonLink>}
        />
      ) : !visible.length ? (
        <EmptyState title="Sin anuncios en este periodo" body="Ningún anuncio ligado estuvo activo en estos días. Prueba con otro periodo." />
      ) : (
        <>
          <section className="space-y-2" aria-labelledby="ads-totals">
            <div className="px-1">
              <h2 id="ads-totals" className="eyebrow">De los anuncios activos en este periodo · {visible.length} {visible.length === 1 ? 'anuncio' : 'anuncios'}</h2>
              <p className="mt-0.5 text-meta text-muted">Cada cifra es el acumulado del anuncio desde su inicio (Meta guarda hasta 36 meses). El alcance se suma por anuncio: una misma persona puede contar más de una vez.</p>
            </div>
            {summary.currency === null && <Notice tone="active">Los anuncios usan monedas distintas: el gasto se ve en cada uno.</Notice>}
            {foreign && <Notice tone="active">Las cuentas publicitarias usan {summary.currency}; el presupuesto planeado está en MXN.</Notice>}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card className="col-span-2 space-y-1.5 px-4 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="eyebrow">Gasto vs. planeado</p>
                  <p className="font-mono text-meta text-muted">{share === null ? '—' : `${share}%`}</p>
                </div>
                <p className="font-mono text-stat tabular-nums text-fg">{summary.currency === null ? '—' : moneyOrDash(summary.spend, summary.currency)} <span className="text-body text-muted">de {money(summary.planned, 'MXN')}</span></p>
                {share !== null && (
                  <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Gastado contra planeado" aria-valuenow={Math.min(100, share)} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full bg-pink" style={{ width: `${Math.min(100, share)}%` }} />
                  </div>
                )}
              </Card>
              <Stat label="Alcance" value={formatCount(summary.reach)} />
              <Stat label="Clics" value={formatCount(summary.clicks)} />
              {summary.results.length === 0 && <Stat label="Resultados" value="—" hint="Costo por resultado: —" className="col-span-2" />}
              {summary.results.map((r) => (
                <Stat
                  key={r.objective}
                  label={RESULT_LABEL[r.objective]}
                  value={formatCount(r.result)}
                  hint={`Costo por resultado: ${summary.currency === null ? '—' : moneyOrDash(r.cost, summary.currency)}`}
                  className="col-span-2 sm:col-span-1"
                />
              ))}
            </div>
          </section>

          <section className="space-y-2" aria-labelledby="ads-rows">
            <h2 id="ads-rows" className="eyebrow px-1">Por anuncio</h2>
            <ul className="space-y-2">
              {visible.map((a) => (
                <li key={a.id}><AdRow ad={a} today={a.today} now={nowDate} color={brands.find((b) => b.id === a.brandId)?.color} /></li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  )
}

function AdRow({ ad, today, now, color }: { ad: AdStatsRow; today: string; now: Date; color?: string }) {
  const t = ad.totals
  const planned = plannedToDate(ad, today)
  const result = t ? resultFor(ad.objective, t) : null
  const numbers = [
    ['Gastado', `${moneyOrDash(t?.spend ?? null, ad.currency)} de ${money(planned, 'MXN')}`],
    [RESULT_LABEL[ad.objective], formatCount(result)],
    ['Costo por resultado', moneyOrDash(t ? costPerResult(t.spend, result) : null, ad.currency)],
    ['Alcance', formatCount(t?.reach ?? null)],
    ['Clics', formatCount(t?.clicks ?? null)],
  ]
  return (
    <Card className="space-y-2.5 px-3 py-2.5">
      <div className="min-w-0">
        <Link href={`/calendar?anuncio=${ad.id}`} scroll={false} className="flex items-center gap-1.5 text-body text-fg hover:underline">
          {color && <BrandDot color={color} />}<span className="truncate">{ad.name}</span>
        </Link>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-meta text-muted">
          {ad.campaignName && <span className="break-all">{ad.campaignName}</span>}
          <span>{ad.campaignName ? '· ' : ''}{timeAgo(ad.syncedAt, now, ad.error !== null)}</span>
        </p>
        {ad.error && <p className="mt-0.5 break-words text-meta text-danger-text">{ad.error}</p>}
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-line pt-2 sm:grid-cols-3 lg:grid-cols-5">
        {numbers.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="truncate text-meta text-muted">{label}</dt>
            <dd className="font-mono text-group tabular-nums text-fg">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}
