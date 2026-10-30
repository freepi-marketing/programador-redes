import { ExternalLink } from 'lucide-react'
import { BrandDot, ButtonLink, Card, EmptyState, PageHeader, Segmented } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { loadBrands } from '@/lib/posts/queries'
import { loadStats, type StatsAccount, type StatsPostRow } from '@/lib/stats/queries'
import {
  accountKey, dedupeAccounts, dedupeFollowerRows, dedupePosts, followerSeries, followersDelta, formatCount, formatDay, formatDelta, formatPercent,
  interactionsOf, parseNetwork, parsePeriod, parseSort, PERIODS, POST_SORTS, STATS_NETWORKS, sumPosts, timeAgo, topPosts,
} from '@/lib/stats/summary'
import { dayKeyInTz, TEAM_TZ } from '@/lib/time'
import { CopyLink } from '../posts/copy-link'
import { FollowerChart } from './follower-chart'
import { PostThumb } from './post-thumb'

type Params = { marca?: string; red?: string; periodo?: string; tab?: string; orden?: string }

export default async function StatsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams
  const brands = await loadBrands()
  const brand = brands.find((b) => b.id === params.marca) ?? null
  const network = parseNetwork(params.red)
  const days = parsePeriod(params.periodo)
  const tab = params.tab === 'anuncios' ? 'anuncios' : 'redes'
  const sort = parseSort(params.orden)
  const sortParam = POST_SORTS.find((s) => s.id === sort)!.param
  const now = Date.now()

  const href = (over: Partial<Params>) => {
    const values: Params = { marca: brand?.id, red: network ?? undefined, periodo: days === 30 ? undefined : String(days), tab: tab === 'redes' ? undefined : tab, orden: sort === 'views' ? undefined : sortParam, ...over }
    const query = new URLSearchParams(Object.entries(values).filter(([, v]) => v) as [string, string][]).toString()
    return query ? `/estadisticas?${query}` : '/estadisticas'
  }

  const { accounts: rawAccounts, posts: rawPosts, followers } = tab === 'redes'
    ? await loadStats({ brandId: brand?.id ?? null, network, days, now })
    : { accounts: [], posts: [], followers: [] }
  const accounts = dedupeAccounts(rawAccounts)
  const posts = dedupePosts(rawPosts)
  const series = followerSeries(dedupeFollowerRows(followers))
  const totals = sumPosts(posts)
  const lastSync = accounts.reduce<string | null>((latest, a) => (a.stats_synced_at && (!latest || a.stats_synced_at > latest) ? a.stats_synced_at : latest), null)

  const lines = [...series.values()]
  const currentFollowers = lines.length ? lines.reduce((total, s) => total + s[s.length - 1].followers, 0) : null
  const deltas = lines.map(followersDelta).filter((d): d is number => d !== null)
  const followersChange = deltas.length ? deltas.reduce((a, b) => a + b, 0) : null
  const hasData = posts.length > 0 || lines.length > 0

  const subtitle = tab === 'anuncios' ? 'Anuncios' : lastSync ? `Actualizado ${timeAgo(lastSync, now)}` : 'Sin sincronizar todavía'

  return (
    <div className="space-y-4">
      <PageHeader title="Estadísticas" subtitle={subtitle} actions={
        <Segmented items={[
          { label: 'Redes', href: href({ tab: undefined }), active: tab === 'redes' },
          { label: 'Anuncios', href: href({ tab: 'anuncios' }), active: tab === 'anuncios' },
        ]} />
      } />

      {tab === 'anuncios' ? (
        <EmptyState title="Conecta tus cuentas publicitarias" body="Aquí verás el gasto contra lo planeado, los resultados y el costo por resultado de cada anuncio." />
      ) : (
        <>
          <div className="space-y-2">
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
              <Segmented items={PERIODS.map((p) => ({ label: `${p} días`, href: href({ periodo: p === 30 ? undefined : String(p) }), active: days === p }))} />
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
            <>
              <section className="space-y-2" aria-labelledby="stats-totals">
                <div className="px-1">
                  <h2 id="stats-totals" className="eyebrow">De lo publicado en este periodo · {posts.length} {posts.length === 1 ? 'publicación' : 'publicaciones'}</h2>
                  <p className="mt-0.5 text-meta text-muted">El alcance se suma por publicación: una misma persona puede contar más de una vez.</p>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  <Stat label="Vistas" value={formatCount(totals.views)} />
                  <Stat label="Alcance" value={formatCount(totals.reach)} />
                  <Stat label="Interacciones" value={formatCount(totals.interactions)} />
                  <Stat label="Guardados" value={formatCount(totals.saves)} />
                  <Stat label="Compartidos" value={formatCount(totals.shares)} className="col-span-2 sm:col-span-1" />
                </div>
              </section>

              <section className="space-y-2" aria-labelledby="stats-followers">
                <h2 id="stats-followers" className="eyebrow px-1">Seguidores</h2>
                <Stat
                  label="Total actual"
                  value={formatCount(currentFollowers)}
                  hint={followersChange === null ? 'Sin historial suficiente para ver el cambio' : `${formatDelta(followersChange)} en el periodo`}
                />
                <div className="grid gap-3 lg:grid-cols-2">
                  {accounts.map((a) => (
                    <FollowerChart key={a.id} name={a.display_name} network={a.network} series={series.get(accountKey(a)) ?? []} />
                  ))}
                </div>
              </section>

              <section className="space-y-2" aria-labelledby="stats-top">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <h2 id="stats-top" className="eyebrow">Mejores publicaciones</h2>
                  <div className="max-w-full overflow-x-auto">
                    <Segmented items={POST_SORTS.map((s) => ({ label: s.label, href: href({ orden: s.id === 'views' ? undefined : s.param }), active: s.id === sort, scroll: false }))} />
                  </div>
                </div>
                {posts.length ? (
                  <ol className="space-y-2">
                    {topPosts(posts, 10, sort).map((p) => (
                      <li key={p.id}><PostRow post={p} accounts={rawAccounts} timezone={brands.find((b) => b.id === p.brandId)?.timezone ?? TEAM_TZ} /></li>
                    ))}
                  </ol>
                ) : (
                  <p className="rounded-row border border-dashed border-line-strong px-4 py-6 text-center text-body text-muted">No se publicó nada en este periodo.</p>
                )}
              </section>
            </>
          )}

          {accounts.length > 0 && <SyncDetails accounts={accounts} now={now} />}
        </>
      )}
    </div>
  )
}

function Stat({ label, value, hint, className }: { label: string; value: string; hint?: string; className?: string }) {
  return (
    <Card className={`space-y-1.5 px-4 py-3 ${className ?? ''}`}>
      <p className="eyebrow">{label}</p>
      <p className="text-stat text-fg">{value}</p>
      {hint && <p className="text-meta text-muted">{hint}</p>}
    </Card>
  )
}

function PostRow({ post, accounts, timezone }: { post: StatsPostRow; accounts: StatsAccount[]; timezone: string }) {
  const account = accounts.find((a) => a.id === post.accountId)!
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
          <p className="line-clamp-2 text-body text-fg">{post.caption || <span className="text-muted">Sin texto</span>}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-meta text-muted">
            <NetworkIcon network={account.network} className="size-3.5" />
            <span>{account.display_name}</span>
            <span>· {formatDay(dayKeyInTz(post.publishedAt, timezone))}</span>
          </p>
        </div>
        {post.permalink && (
          <div className="flex shrink-0 items-start gap-2">
            <CopyLink url={post.permalink} compact className="p-1" />
            <a href={post.permalink} target="_blank" rel="noreferrer" title="Ver publicación" aria-label="Ver publicación" className="rounded-ctrl p-1 text-info-text hover:underline">
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-2 border-t border-line pt-2 lg:grid-cols-6">
        {numbers.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="truncate text-meta text-muted">{label}</dt>
            <dd className="text-group text-fg">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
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
