import { ExternalLink } from 'lucide-react'
import { BrandDot, ButtonLink, Card, EmptyState, PageHeader, Segmented, Tag } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { loadBrands } from '@/lib/posts/queries'
import { buckets, byFormat, byNetwork, change, dailySeries, heatmap, hourLabel, WEEKDAYS, type BreakdownPost, type Metric } from '@/lib/stats/breakdown'
import { loadStats, loadStoryInsights, type StatsAccount, type StatsPostRow, type StoryInsightRow } from '@/lib/stats/queries'
import {
  accountKey, dedupeAccounts, dedupeFollowerRows, dedupePosts, followerSeries, followersDelta, formatCount, formatDay, formatDelta, formatPercent,
  interactionsOf, monthWindow, parseMonth, parseNetwork, parsePeriod, parseSort, periodStart, recentMonths, safeHttpUrl, PERIODS, POST_SORTS, STATS_NETWORKS, sumPosts, timeAgo, topPosts,
} from '@/lib/stats/summary'
import { dayKeyInTz, TEAM_TZ } from '@/lib/time'
import { cn } from '@/lib/ui/cn'
import { CopyLink } from '../posts/copy-link'
import { AdsTab } from './ads-tab'
import { InsightCard } from './insight-card'
import { MonthPicker } from './month-picker'
import { PostThumb } from './post-thumb'
import { Delta, Kpi, NETWORK_COLOR, Panel, PanelTitle, Sparkline } from './parts'
import { TopPostCard } from './top-post-card'
import { TrendChart } from './trend-chart'

type Params = { marca?: string; red?: string; periodo?: string; mes?: string; tab?: string; orden?: string }

const TOP_CARDS = 6
const SORT_UNIT = { views: 'vistas', saves: 'guardados', shares: 'compartidos', completionRate: 'vista completa' } as const
const snippet = (caption: string) => [...caption.replace(/\s+/g, ' ').trim()].slice(0, 90).join('')

import { requireRole } from '@/lib/auth/server-role'
export default async function StatsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireRole(['admin', 'community'])
  const params = await searchParams
  const brands = await loadBrands()
  const brand = brands.find((b) => b.id === params.marca) ?? null
  const network = parseNetwork(params.red)
  const month = parseMonth(params.mes)
  const days = parsePeriod(params.periodo)
  const tab = params.tab === 'anuncios' ? 'anuncios' : 'redes'
  const sort = parseSort(params.orden)
  const sortParam = POST_SORTS.find((s) => s.id === sort)!.param
  const now = Date.now()
  const months = recentMonths(now, 3, TEAM_TZ)
  const allMonths = recentMonths(now, 12, TEAM_TZ).reverse()
  const mWin = month ? monthWindow(month, TEAM_TZ) : null

  const href = (over: Partial<Params>) => {
    const values: Params = {
      marca: brand?.id,
      red: network ?? undefined,
      periodo: !month && days !== 30 ? String(days) : undefined,
      mes: month ?? undefined,
      tab: tab === 'redes' ? undefined : tab,
      orden: sort === 'views' ? undefined : sortParam,
      ...over,
    }
    const query = new URLSearchParams(Object.entries(values).filter(([, v]) => v) as [string, string][]).toString()
    return query ? `/estadisticas?${query}` : '/estadisticas'
  }
  const tabs = (
    <Segmented items={[
      { label: 'Redes', href: href({ tab: undefined }), active: tab === 'redes' },
      { label: 'Anuncios', href: href({ tab: 'anuncios' }), active: tab === 'anuncios' },
      { label: 'Email (Brevo)', href: '/estadisticas/email', active: false },
    ]} />
  )

  if (tab === 'anuncios') {
    return (
      <div className="space-y-4">
        <PageHeader title="Estadísticas" subtitle="Anuncios" actions={tabs} />
        <AdsTab
          brands={brands}
          brand={brand}
          days={days}
          now={now}
          brandHref={(id) => href({ marca: id })}
          periodHref={(p) => href({ periodo: p === 30 ? undefined : String(p) })}
        />
      </div>
    )
  }

  // Se trae el doble del periodo (o el mes elegido + el mes anterior) para comparar.
  const { accounts: rawAccounts, posts: rawPosts, followers: rawFollowers } = await loadStats({
    brandId: brand?.id ?? null,
    network,
    days: days * 2,
    now,
    range: mWin ? { fromIso: mWin.prevStartIso, toIso: mWin.endIso, fromDay: mWin.prevStartDay, toDay: mWin.endDay } : undefined,
  })
  const start = mWin ? { day: mWin.startDay, iso: mWin.startIso } : periodStart(now, days, TEAM_TZ)
  const igAccountIds = rawAccounts.filter((a) => a.network === 'instagram').map((a) => a.id)
  const storyInsights = await loadStoryInsights({
    accountIds: igAccountIds,
    fromIso: start.iso,
    toIso: mWin ? mWin.endIso : undefined,
  }).catch(() => [] as StoryInsightRow[])
  const spanDays = mWin ? mWin.days : days
  const periodLabel = mWin ? mWin.label : `últimos ${days} días`
  const prevLabel = mWin ? mWin.prevLabel : `los ${days} días anteriores`
  const accounts = dedupeAccounts(rawAccounts)
  const allPosts = dedupePosts(rawPosts)
  const posts = allPosts.filter((p) => p.publishedAt >= start.iso)
  const previous = allPosts.filter((p) => p.publishedAt < start.iso)
  const series = followerSeries(dedupeFollowerRows(rawFollowers.filter((f) => f.day >= start.day)))
  const totals = sumPosts(posts)
  const before = sumPosts(previous)
  const lastSync = accounts.reduce<string | null>((latest, a) => (a.stats_synced_at && (!latest || a.stats_synced_at > latest) ? a.stats_synced_at : latest), null)

  const accountOf = new Map(rawAccounts.map((a) => [a.id, a]))
  const tzOf = new Map(brands.map((b) => [b.id, b.timezone]))
  const rich: BreakdownPost[] = posts.map((p) => ({ ...p, network: accountOf.get(p.accountId)?.network ?? 'otra', timezone: tzOf.get(p.brandId) ?? TEAM_TZ }))
  const daily = dailySeries(rich, start.day, spanDays)
  const trendOf = (metric: Metric) => buckets(dailySeries(rich, start.day, spanDays, metric))
  const networks = byNetwork(rich)
  const formats = byFormat(rich)
  const heat = heatmap(rich)
  const heatMax = Math.max(...heat.cells.map((c) => c.perPost), 1)

  const lines = [...series.values()]
  const currentFollowers = lines.length ? lines.reduce((total, s) => total + s[s.length - 1].followers, 0) : null
  const deltas = lines.map(followersDelta).filter((d): d is number => d !== null)
  const followersChange = deltas.length ? deltas.reduce((a, b) => a + b, 0) : null
  const hasData = posts.length > 0 || lines.length > 0
  const viewsChange = change(totals.views, before.views)
  const best = topPosts(posts, 10, sort)

  // Lectura: un resumen fijo que siempre está, y los datos para que Claude escriba uno mejor.
  const scope = brand?.name ?? 'Todas las marcas'
  const fallback = totals.views === null
    ? `${posts.length} ${posts.length === 1 ? 'publicación' : 'publicaciones'} en ${periodLabel}.`
    : viewsChange === null
      ? `${formatCount(totals.views)} vistas en ${posts.length} publicaciones en ${periodLabel}.`
      : `Las vistas ${viewsChange >= 0 ? 'subieron' : 'bajaron'} ${Math.abs(viewsChange)} % contra ${prevLabel}: ${formatCount(totals.views)} en ${posts.length} publicaciones.`
  const tip = heat.best && heat.cells.length >= 3 ? `Tu mejor horario: ${WEEKDAYS[heat.best.weekday]} a las ${hourLabel(heat.best.hour)}, con ${formatCount(heat.best.perPost)} vistas por pieza.` : null
  const facts = [
    `Marca: ${scope}${network ? ` (solo ${NETWORK_LABEL[network]})` : ''}. Periodo: ${periodLabel} contra ${prevLabel}.`,
    `Publicaciones: ${posts.length} (antes ${previous.length}). Vistas: ${formatCount(totals.views)} (antes ${formatCount(before.views)}). Alcance: ${formatCount(totals.reach)} (antes ${formatCount(before.reach)}). Interacciones: ${formatCount(totals.interactions)} (antes ${formatCount(before.interactions)}). Guardados: ${formatCount(totals.saves)} (antes ${formatCount(before.saves)}). Compartidos: ${formatCount(totals.shares)} (antes ${formatCount(before.shares)}).`,
    `Por red: ${networks.map((n) => `${NETWORK_LABEL[n.key as keyof typeof NETWORK_LABEL] ?? n.key} ${n.posts} publicaciones, ${formatCount(n.views)} vistas, ${formatCount(n.perPost)} por pieza`).join('; ')}.`,
    `Por formato: ${formats.map((f) => `${f.key} ${f.posts} piezas, ${formatCount(f.perPost)} vistas por pieza`).join('; ')}.`,
    `Mejores horarios (vistas por pieza): ${[...heat.cells].sort((a, b) => b.perPost - a.perPost).slice(0, 3).map((c) => `${WEEKDAYS[c.weekday]} ${hourLabel(c.hour)}: ${formatCount(c.perPost)} en ${c.posts} piezas`).join('; ')}.`,
    `Seguidores: ${formatCount(currentFollowers)} en total${followersChange === null ? '' : `, cambio ${formatDelta(followersChange)}`}. ${accounts.map((a) => { const s = series.get(accountKey(a)) ?? []; const d = followersDelta(s); return s.length ? `${NETWORK_LABEL[a.network]} ${a.display_name}: ${formatCount(s[s.length - 1].followers)}${d === null ? '' : ` (${formatDelta(d)})`}` : null }).filter(Boolean).join('; ')}.`,
    `Mejores publicaciones por vistas: ${topPosts(posts, 3).map((p) => `"${snippet(p.caption)}" (${NETWORK_LABEL[accountOf.get(p.accountId)!.network]}, ${formatCount(p.views)} vistas, ${formatCount(p.saves)} guardados)`).join('; ')}.`,
  ].join('\n')
  const insightKey = [brand?.id ?? 'todas', network ?? 'todas', month ?? days, dayKeyInTz(new Date(now).toISOString(), TEAM_TZ)].join('|')

  const xLabels: [number, string][] = [0, 1 / 3, 2 / 3, 1].map((at) => [at, formatDay(daily[Math.round(at * (daily.length - 1))].day)])

  return (
    // El color de la página es el de la marca que se está viendo.
    <div className="relative space-y-4" style={{ '--brand': brand?.color ?? 'var(--fl-pink)' } as React.CSSProperties}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-16 -z-10 h-72 md:-inset-x-4"
        style={{
          background: 'radial-gradient(56% 90% at 32% 0%, color-mix(in srgb, var(--brand) 15%, transparent), transparent 72%), radial-gradient(40% 78% at 82% 8%, color-mix(in srgb, var(--fl-blue) 9%, transparent), transparent 72%)',
          maskImage: 'linear-gradient(to right, transparent 0%, black 16%, black 86%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 16%, black 86%, transparent 100%)',
        }}
      />

      <header className="relative flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">Estadísticas · {periodLabel} · {lastSync ? `actualizado ${timeAgo(lastSync, now)}` : 'sin sincronizar todavía'}</p>
          <h1 className="mt-1 truncate text-[30px] font-semibold leading-tight tracking-[-0.02em] text-fg sm:text-[36px]">
            {scope}<span style={{ color: 'var(--brand)' }}>.</span>
          </h1>
        </div>
        {tabs}
      </header>

      <div className="relative space-y-2">
        <nav aria-label="Marca" className="flex gap-1.5 overflow-x-auto pb-1">
          <ButtonLink href={href({ marca: undefined })} size="sm" variant={brand ? 'secondary' : 'primary'}>Todas</ButtonLink>
          {brands.map((b) => (
            <ButtonLink key={b.id} href={href({ marca: b.id })} size="sm" variant={brand?.id === b.id ? 'primary' : 'secondary'}>
              <BrandDot color={b.color} />{b.name}
            </ButtonLink>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented items={[
            { label: 'Todas', href: href({ red: undefined }), active: !network },
            ...STATS_NETWORKS.map((n) => ({ label: NETWORK_LABEL[n], href: href({ red: n }), active: network === n })),
          ]} />
          <Segmented items={PERIODS.map((p) => ({ label: `${p} días`, href: href({ periodo: p === 30 ? undefined : String(p), mes: undefined }), active: !month && days === p }))} />
          <Segmented items={months.map((m) => ({ label: m.shortLabel, href: href({ mes: m.ym, periodo: undefined }), active: month === m.ym }))} />
          <MonthPicker
            months={allMonths}
            selected={month}
            hrefs={Object.fromEntries(allMonths.map((m) => [m.ym, href({ mes: m.ym, periodo: undefined })]))}
          />
        </div>
      </div>

      {!rawAccounts.length ? (
        <EmptyState
          title="No hay cuentas conectadas con este filtro"
          body="Conecta una cuenta desde su marca o cambia los filtros."
          action={<ButtonLink href="/brands">Ir a Marcas</ButtonLink>}
        />
      ) : !hasData ? (
        <EmptyState
          title={lastSync ? 'Sin datos en este periodo' : 'Aún no hay estadísticas'}
          body={lastSync ? 'No hay publicaciones ni seguidores registrados con estos filtros. Prueba con otro periodo.' : 'Los números se traen de las redes cada 3 horas. Aparecerán aquí después de la primera sincronización.'}
        />
      ) : (
        <div className="relative grid grid-cols-2 gap-3.5 lg:grid-cols-12">
          <Panel className="col-span-2 overflow-hidden lg:col-span-8" style={{ background: 'linear-gradient(180deg, color-mix(in srgb, var(--brand) 7%, transparent), transparent 55%), var(--surface)' }}>
            <PanelTitle aside={`${posts.length} ${posts.length === 1 ? 'publicación' : 'publicaciones'}`}>Vistas de lo publicado</PanelTitle>
            <p className="mt-2 text-[52px] font-semibold leading-none tracking-[-0.04em] tabular-nums text-fg sm:text-[68px]">{formatCount(totals.views)}</p>
            <p className="mt-2.5 flex flex-wrap items-center gap-2 text-body text-muted">
              <Delta percent={viewsChange} />
              {before.views !== null && <span>contra {prevLabel} ({formatCount(before.views)})</span>}
            </p>
            <div className="mt-3">
              <TrendChart
                points={daily.map((d) => ({ value: d.value, label: `${formatDay(d.day)} · ${formatCount(d.value)} vistas${d.posts ? ` · ${d.posts} ${d.posts === 1 ? 'pieza' : 'piezas'}` : ''}` }))}
                xLabels={xLabels}
                summary={`Vistas por día de publicación: ${formatCount(totals.views)} en ${periodLabel}.`}
              />
            </div>
          </Panel>

          <div className="col-span-2 lg:col-span-4">
            <div className="h-full [&>section]:h-full">
              <InsightCard cacheKey={insightKey} facts={facts} fallback={fallback} tip={tip} />
            </div>
          </div>

          <div className="lg:col-span-3"><Kpi label="Alcance" value={totals.reach} percent={change(totals.reach, before.reach)} trend={trendOf('reach')} /></div>
          <div className="lg:col-span-3"><Kpi label="Interacciones" value={totals.interactions} percent={change(totals.interactions, before.interactions)} trend={trendOf('interactions')} /></div>
          <div className="lg:col-span-3"><Kpi label="Guardados" value={totals.saves} percent={change(totals.saves, before.saves)} trend={trendOf('saves')} /></div>
          <div className="lg:col-span-3"><Kpi label="Compartidos" value={totals.shares} percent={change(totals.shares, before.shares)} trend={trendOf('shares')} /></div>

          {networks.length > 0 && (
            <Panel className="col-span-2 lg:col-span-5">
              <PanelTitle>De dónde vienen las vistas</PanelTitle>
              <div className="mb-3 mt-4 flex h-3.5 gap-[3px] overflow-hidden rounded-full" aria-hidden>
                {networks.filter((n) => n.views > 0).map((n) => <span key={n.key} className="rounded-full" style={{ flex: n.views, background: NETWORK_COLOR[n.key] ?? 'var(--border-strong)' }} />)}
              </div>
              <ul>
                {networks.map((n) => (
                  <li key={n.key} className="flex items-center gap-2.5 border-t border-line py-2.5 text-body first:border-t-0">
                    <span className="grid size-6 shrink-0 place-items-center rounded-[8px] text-[#0B0B0E]" style={{ background: NETWORK_COLOR[n.key] ?? 'var(--border-strong)' }}>
                      <NetworkIcon network={n.key as keyof typeof NETWORK_LABEL} className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-fg">
                      {NETWORK_LABEL[n.key as keyof typeof NETWORK_LABEL] ?? n.key}
                      <span className="text-meta text-muted"> · {n.posts} {n.posts === 1 ? 'pieza' : 'piezas'} · {formatCount(n.perPost)} por pieza</span>
                    </span>
                    <b className="font-semibold tabular-nums text-fg">{formatCount(n.views)}</b>
                    <span className="w-9 text-right text-meta tabular-nums text-muted">{totals.views ? `${Math.round((n.views / totals.views) * 100)} %` : ''}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel className={cn('col-span-2', networks.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12')}>
            <PanelTitle>Seguidores</PanelTitle>
            <p className="mt-2 flex flex-wrap items-baseline gap-2.5">
              <span className="text-[30px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-fg">{formatCount(currentFollowers)}</span>
              {followersChange === null
                ? <span className="text-meta text-muted">Sin historial suficiente para ver el cambio</span>
                : <Change value={followersChange} suffix=" en el periodo" />}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {accounts.map((a) => {
                const points = series.get(accountKey(a)) ?? []
                const delta = followersDelta(points)
                return (
                  <div key={a.id} className="min-w-0 rounded-[16px] bg-surface-2 p-3.5">
                    <p className="flex items-center gap-1.5 text-meta text-muted">
                      <NetworkIcon network={a.network} className="size-3.5 shrink-0" />
                      <span className="truncate">{a.display_name}</span>
                    </p>
                    <p className="mt-1 text-[20px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-fg">{formatCount(points.at(-1)?.followers ?? null)}</p>
                    {delta !== null && <Change value={delta} />}
                    {points.length >= 2
                      ? <Sparkline values={points.map((p) => p.followers)} color={NETWORK_COLOR[a.network]} fill className="mt-2 h-10 w-full" />
                      : <p className="mt-2 text-meta text-muted">La curva crece desde hoy</p>}
                  </div>
                )
              })}
            </div>
          </Panel>

          <Panel className="col-span-2 lg:col-span-12" aria-labelledby="stats-top">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="stats-top" className="text-[13.5px] font-medium text-fg-2">Lo que mejor funcionó</h2>
              <div className="max-w-full overflow-x-auto">
                <Segmented items={POST_SORTS.map((s) => ({ label: s.label, href: href({ orden: s.id === 'views' ? undefined : s.param }), active: s.id === sort, scroll: false }))} />
              </div>
            </div>
            {best.length ? (
              <>
                <ol className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {best.slice(0, TOP_CARDS).map((p, i) => (
                    <li key={p.id}>
                      <TopPostCard post={{
                        id: p.id,
                        rank: i + 1,
                        network: accountOf.get(p.accountId)!.network,
                        caption: p.caption,
                        removed: p.removedAt !== null,
                        permalink: safeHttpUrl(p.permalink),
                        thumbnailUrl: safeHttpUrl(p.thumbnailUrl),
                        value: sort === 'completionRate' ? formatPercent(p.completionRate) : formatCount(p[sort]),
                        unit: SORT_UNIT[sort],
                        likes: p.likes === null ? null : formatCount(p.likes),
                        saves: p.saves ? formatCount(p.saves) : null,
                        shares: p.shares ? formatCount(p.shares) : null,
                      }} />
                    </li>
                  ))}
                </ol>
                <details className="mt-4 text-body text-fg-2">
                  <summary className="cursor-pointer text-control text-info-text hover:underline">Ver las {best.length} con todos sus números</summary>
                  <ol className="mt-3 space-y-2">
                    {best.map((p) => (
                      <li key={p.id}><PostRow post={p} accounts={rawAccounts} timezone={tzOf.get(p.brandId) ?? TEAM_TZ} /></li>
                    ))}
                  </ol>
                </details>
              </>
            ) : (
              <p className="mt-4 rounded-row border border-dashed border-line-strong px-4 py-6 text-center text-body text-muted">No se publicó nada en este periodo.</p>
            )}
          </Panel>

          {heat.cells.length > 0 && (
            <Panel className="col-span-2 lg:col-span-7">
              <PanelTitle aside="vistas por pieza, según cuándo se publicó">Cuándo te ven más</PanelTitle>
              <div className="mt-4 grid grid-cols-[38px_repeat(7,minmax(0,1fr))] items-center gap-[5px] text-meta text-muted">
                <span />
                {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <span key={i} className="text-center" title={WEEKDAYS[i]}>{d}</span>)}
                {heat.hours.map((hour) => (
                  <HeatRow key={hour} hour={hour} cells={heat.cells.filter((c) => c.hour === hour)} max={heatMax} />
                ))}
              </div>
              {posts.length < 12 && <p className="mt-3 text-meta text-muted">Con pocas publicaciones esto es solo una pista; se afina conforme haya más.</p>}
            </Panel>
          )}

          {formats.length > 0 && (
            <Panel className={cn('col-span-2', heat.cells.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12')}>
              <PanelTitle aside="vistas por pieza">Por formato</PanelTitle>
              <ul className="mt-4 space-y-4">
                {formats.map((f) => (
                  <li key={f.key}>
                    <p className="flex items-baseline justify-between gap-2 text-body">
                      <b className="font-semibold text-fg">{f.key}</b>
                      <span className="text-meta tabular-nums text-muted">{formatCount(f.perPost)} · {f.posts} {f.posts === 1 ? 'pieza' : 'piezas'}</span>
                    </p>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(3, (f.perPost / Math.max(formats[0].perPost, 1)) * 100)}%`, background: 'linear-gradient(90deg, var(--brand), color-mix(in srgb, var(--brand) 55%, #fff))' }} />
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {igAccountIds.length > 0 && (
            <StoriesPanel stories={storyInsights} accounts={rawAccounts} tzOf={tzOf} />
          )}
        </div>
      )}

      {accounts.length > 0 && <SyncDetails accounts={accounts} now={now} />}
    </div>
  )
}

/** Cambio en número (seguidores): +3, −25 o "sin cambio". */
function Change({ value, suffix = '' }: { value: number; suffix?: string }) {
  return (
    <span className={cn('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium tabular-nums', value === 0 ? 'bg-surface text-fg-2' : value > 0 ? 'bg-success-soft text-success-text' : 'bg-danger-soft text-danger-text')}>
      {value === 0 ? 'sin cambio' : `${formatDelta(value)}${suffix}`}
    </span>
  )
}

function HeatRow({ hour, cells, max }: { hour: number; cells: { weekday: number; posts: number; perPost: number }[]; max: number }) {
  return (
    <>
      <span className="font-mono text-[10px]">{hourLabel(hour)}</span>
      {Array.from({ length: 7 }, (_, weekday) => {
        const cell = cells.find((c) => c.weekday === weekday)
        const label = cell ? `${WEEKDAYS[weekday]} ${hourLabel(hour)}: ${formatCount(cell.perPost)} vistas por pieza (${cell.posts} ${cell.posts === 1 ? 'pieza' : 'piezas'})` : undefined
        return (
          <span
            key={weekday}
            title={label}
            aria-label={label}
            role={cell ? 'img' : undefined}
            className="h-7 rounded-[7px] bg-surface-2"
            style={cell ? { background: `color-mix(in srgb, var(--brand) ${Math.round(18 + 82 * (cell.perPost / max))}%, transparent)` } : undefined}
          />
        )
      })}
    </>
  )
}

function PostRow({ post, accounts, timezone }: { post: StatsPostRow; accounts: StatsAccount[]; timezone: string }) {
  const account = accounts.find((a) => a.id === post.accountId)!
  const permalink = safeHttpUrl(post.permalink)
  const numbers = [
    ['Vistas', formatCount(post.views)],
    ['Alcance', formatCount(post.reach)],
    ['Interacciones', formatCount(interactionsOf(post))],
    ['Guardados', formatCount(post.saves)],
    ['Compartidos', formatCount(post.shares)],
    ['Vista completa', formatPercent(post.completionRate)],
  ]
  return (
    <Card className="space-y-2.5 px-3 py-2.5">
      <div className="flex gap-3">
        <PostThumb url={post.thumbnailUrl} network={account.network} />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-body text-fg">{post.removedAt && <Tag>Eliminada</Tag>} {post.caption || <span className="text-muted">Sin texto</span>}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-meta text-muted">
            <NetworkIcon network={account.network} className="size-3.5" />
            <span>{account.display_name}</span>
            <span>· {formatDay(dayKeyInTz(post.publishedAt, timezone))}</span>
          </p>
        </div>
        {permalink && (
          <div className="flex shrink-0 items-start gap-2">
            <CopyLink url={permalink} compact className="p-1" />
            <a href={permalink} target="_blank" rel="noreferrer" title="Ver publicación" aria-label="Ver publicación" className="rounded-ctrl p-1 text-info-text hover:underline">
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-2 border-t border-line pt-2 lg:grid-cols-6">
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

function StoriesPanel({ stories, accounts, tzOf }: { stories: StoryInsightRow[]; accounts: StatsAccount[]; tzOf: Map<string, string> }) {
  const accountOf = new Map(accounts.map((a) => [a.id, a]))
  const totalViews = stories.reduce((s, r) => s + (r.views ?? 0), 0)
  const reachRows = stories.filter((r) => r.reach !== null)
  const avgReach = reachRows.length ? Math.round(reachRows.reduce((s, r) => s + (r.reach ?? 0), 0) / reachRows.length) : null
  const totalReplies = stories.reduce((s, r) => s + (r.replies ?? 0), 0)
  const totalExits = stories.reduce((s, r) => s + (r.exits ?? 0), 0)
  const retention = totalViews > 0 ? Math.max(0, Math.min(1, 1 - totalExits / totalViews)) : null

  return (
    <Panel className="col-span-2 lg:col-span-12">
      <PanelTitle aside={stories.length ? `${stories.length} ${stories.length === 1 ? 'historia' : 'historias'} en el periodo` : 'Instagram'}>
        Historias de Instagram
      </PanelTitle>
      {!stories.length ? (
        <p className="mt-3 rounded-row border border-dashed border-line-strong px-4 py-5 text-center text-body text-muted">
          Todavía no hay historias registradas en este periodo. Se capturan automáticamente mientras están activas (&lt; 24 h) y al cerrar por webhook <code className="font-mono text-meta">story_insights</code>.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-[16px] border border-line bg-surface-2 px-3.5 py-2.5">
              <dt className="text-meta text-muted">Vistas totales</dt>
              <dd className="font-display mt-0.5 text-[20px] font-semibold tabular-nums text-fg">{formatCount(totalViews)}</dd>
            </div>
            <div className="rounded-[16px] border border-line bg-surface-2 px-3.5 py-2.5">
              <dt className="text-meta text-muted">Alcance promedio</dt>
              <dd className="font-display mt-0.5 text-[20px] font-semibold tabular-nums text-fg">{avgReach === null ? '—' : formatCount(avgReach)}</dd>
            </div>
            <div className="rounded-[16px] border border-line bg-surface-2 px-3.5 py-2.5">
              <dt className="text-meta text-muted">Respuestas</dt>
              <dd className="font-display mt-0.5 text-[20px] font-semibold tabular-nums text-fg">{formatCount(totalReplies)}</dd>
            </div>
            <div className="rounded-[16px] border border-line bg-surface-2 px-3.5 py-2.5">
              <dt className="text-meta text-muted">Retención est.</dt>
              <dd className="font-display mt-0.5 text-[20px] font-semibold tabular-nums text-fg">{formatPercent(retention)}</dd>
            </div>
          </dl>

          <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {stories.slice(0, 9).map((st) => {
              const acc = accountOf.get(st.accountId)
              const tz = tzOf.get(st.brandId) ?? TEAM_TZ
              return (
                <li key={st.id} className="flex items-center gap-3 rounded-[16px] border border-line bg-bg p-2.5">
                  <PostThumb url={st.thumbnailUrl} network="instagram" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-control text-fg">{acc?.display_name ?? 'Instagram'}</span>
                      <Tag>{st.source === 'webhook' ? 'Final 24h' : 'En vivo'}</Tag>
                    </div>
                    <p className="text-meta text-muted">
                      {st.publishedAt ? formatDay(dayKeyInTz(st.publishedAt, tz)) : 'Reciente'} · {st.mediaType === 'VIDEO' ? 'Video' : 'Imagen'}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-fg-2">
                      {formatCount(st.views)} vistas · {formatCount(st.reach)} alc. · {formatCount(st.replies)} resp. · {formatCount(st.exits)} sal.
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Panel>
  )
}

function SyncDetails({ accounts, now }: { accounts: StatsAccount[]; now: number }) {
  const withError = accounts.filter((a) => a.stats_error).length
  return (
    <details className="rounded-row border border-line px-3 py-2 text-meta text-muted">
      <summary className="cursor-pointer">
        Sincronización de {accounts.length} {accounts.length === 1 ? 'cuenta' : 'cuentas'}
        {withError > 0 && <span className="text-danger-text"> · {withError} con aviso</span>}
      </summary>
      <ul className="mt-2 space-y-2">
        {accounts.map((a) => (
          <li key={a.id}>
            <p className="flex flex-wrap items-center gap-x-1.5">
              <NetworkIcon network={a.network} className="size-3.5" />
              <span className="text-fg-2">{a.display_name}</span>
              <span>· {a.stats_synced_at ? `Actualizado ${timeAgo(a.stats_synced_at, now)}` : 'Sin sincronizar'}</span>
            </p>
            {a.stats_error && <p className="mt-0.5 break-words text-danger-text">{a.stats_error}</p>}
          </li>
        ))}
      </ul>
    </details>
  )
}
