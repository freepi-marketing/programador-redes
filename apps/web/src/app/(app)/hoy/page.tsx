import Link from 'next/link'
import { ArrowRight, ChevronRight, MessagesSquare, Wallet } from 'lucide-react'
import { BrandDot, Notice } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { connectionsNeedingAttention } from '@/lib/connections/queries'
import { countNewComments } from '@/lib/comments/queries'
import { pautaStatus } from '@/lib/pautas/calc'
import { loadPautas } from '@/lib/pautas/queries'
import { exactMoney } from '@/lib/planning/spend'
import { buckets, change, dailySeries } from '@/lib/stats/breakdown'
import { loadStats } from '@/lib/stats/queries'
import { dedupePosts, formatCount, periodStart, sumPosts } from '@/lib/stats/summary'
import { dayKeyInTz, timeInTz } from '@/lib/time'
import { cn } from '@/lib/ui/cn'
import type { Tone } from '@/lib/ui/tone'
import { loadPlanning } from '@/lib/planning/queries'
import { loadBrands, loadCalendar } from '@/lib/posts/queries'
import type { TargetStatus } from '@/lib/posts/status'
import { createClient } from '@/lib/supabase/server'
import { BrandPickerModal } from '../calendar/brand-picker-modal'
import { Delta, Panel, PanelTitle, Sparkline } from '../estadisticas/parts'
import { DayTimeline, type TimelineEntry } from './day-timeline'
import { QuickActions } from './quick-actions'
import { TodayDate } from './today-date'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const MOVABLE: TargetStatus[] = ['draft', 'scheduled', 'pending_approval', 'failed', 'expired', 'paused']
const PROBLEMS: TargetStatus[] = ['failed', 'expired', 'paused', 'needs_review']
const TEAM_TZ = 'America/Mexico_City'
const weekday = new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })
const dayName = new Intl.DateTimeFormat('es-MX', { weekday: 'long', timeZone: 'UTC' })
const STAT_TONE: Partial<Record<Tone, string>> = { danger: 'border-danger-text/40 bg-danger-soft', active: 'border-active-text/40 bg-active-soft' }
const VALUE_TONE: Partial<Record<Tone, string>> = { danger: 'text-danger-text', active: 'text-active-text' }
const WAITING: TargetStatus[] = ['scheduled', 'pending_approval']
const WEEK_DAYS = 7

/** Vistas de los últimos 7 días contra los 7 anteriores; null si no se pueden leer (Hoy se ve igual, sin esa tarjeta). */
async function weekViews(now: number) {
  try {
    const { posts: raw } = await loadStats({ brandId: null, network: null, days: WEEK_DAYS * 2, now })
    const start = periodStart(now, WEEK_DAYS, TEAM_TZ)
    const posts = dedupePosts(raw)
    const current = posts.filter((p) => p.publishedAt >= start.iso)
    if (!posts.length) return null
    const views = sumPosts(current).views
    const daily = dailySeries(current.map((p) => ({ ...p, network: '', timezone: TEAM_TZ })), start.day, WEEK_DAYS)
    return { views, posts: current.length, percent: change(views, sumPosts(posts.filter((p) => p.publishedAt < start.iso)).views), trend: buckets(daily, WEEK_DAYS) }
  } catch {
    return null
  }
}

import { requireRole } from '@/lib/auth/server-role'
export default async function TodayPage({ searchParams }: { searchParams: Promise<{ elegir?: string }> }) {
  await requireRole(['admin', 'community'])
  const { elegir } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const email = user?.email ?? ''

  // Las zonas varían por marca: se trae de 36 h antes a 36 h después y el navegador filtra su día.
  const now = Date.now()
  const fromIso = new Date(now - 36 * HOUR).toISOString()
  const toIso = new Date(now + 36 * HOUR).toISOString()
  const nowIso = new Date(now).toISOString()
  const weekAhead = new Date(now + 7 * DAY).toISOString()
  const weekAgo = new Date(now - 7 * DAY).toISOString()
  const count = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0)
  // Lo que está en la papelera no cuenta.
  const targets = () => supabase.from('post_targets').select('id, posts!inner(scheduled_at, deleted_at)', { count: 'exact', head: true }).is('posts.deleted_at', null)

  const [profile, brands, items, planning, scheduled, approval, problems, published, upcoming, comments, pautas, connections, week] = await Promise.all([
    supabase.from('team_profiles').select('display_name').eq('email', email).maybeSingle(),
    loadBrands(),
    loadCalendar(fromIso, toIso),
    loadPlanning({
      fromIso, toIso, fromDay: fromIso.slice(0, 10), toDay: toIso.slice(0, 10),
      include: { activities: true, campaigns: false, ads: false },
    }),
    count(targets().eq('status', 'scheduled').gte('posts.scheduled_at', nowIso).lt('posts.scheduled_at', weekAhead)),
    count(targets().eq('status', 'pending_approval')),
    count(targets().in('status', PROBLEMS)),
    count(targets().eq('status', 'published').gte('published_at', weekAgo)),
    loadCalendar(nowIso, weekAhead),
    countNewComments(),
    loadPautas(),
    // Si falla, Hoy se ve igual: solo sin el aviso.
    connectionsNeedingAttention(now).catch(() => 0),
    weekViews(now),
  ])
  const today = dayKeyInTz(nowIso, TEAM_TZ)
  // Los próximos 7 días, contados por día en la zona del equipo.
  const nextDays = Array.from({ length: 7 }, (_, i) => dayKeyInTz(new Date(now + (i + 1) * DAY).toISOString(), TEAM_TZ))
  const perDay = new Map<string, { count: number; colors: string[] }>()
  for (const i of upcoming) {
    const day = dayKeyInTz(i.scheduledAt, i.brand.timezone)
    const entry = perDay.get(day) ?? { count: 0, colors: [] }
    entry.count++
    if (!entry.colors.includes(i.brand.color)) entry.colors.push(i.brand.color)
    perDay.set(day, entry)
  }
  const livePautas = pautas.filter((p) => ['activa', 'pausada'].includes(pautaStatus(p, today)))
  const name = profile.data?.display_name || email.split('@')[0] || 'equipo'

  const only = brands.length === 1 ? brands[0] : null
  const pick = (what: 'publicacion' | 'archivos') => (only ? `/brands/${only.id}/${what === 'publicacion' ? 'posts/new' : 'media'}` : brands.length ? `/hoy?elegir=${what}` : '/brands')
  const hrefs = {
    post: pick('publicacion'),
    media: pick('archivos'),
    activity: only ? `/calendar?marca=${only.id}&actividad=nueva` : '/calendar?actividad=nueva',
  }

  const entries: TimelineEntry[] = [
    ...items.map((i) => ({
      kind: 'post' as const,
      key: `p-${i.postId}`,
      startsAt: i.scheduledAt,
      title: i.caption || i.title || i.brand.name,
      color: i.brand.color,
      href: i.targets.every((t) => MOVABLE.includes(t.status)) ? `/calendar?editar=${i.postId}` : `/posts/${i.postId}`,
      tz: i.brand.timezone,
      allDay: false,
      targets: i.targets.map((t) => ({ network: t.network, status: t.status, accountName: t.accountName })),
    })),
    ...planning.activities.map((a) => ({
      kind: 'activity' as const,
      key: `a-${a.id}-${a.startsAt}`,
      startsAt: a.startsAt,
      title: a.title,
      color: a.color,
      href: `/calendar?actividad=${a.id}`,
      tz: a.tz,
      allDay: a.allDay,
      targets: [],
    })),
  ]

  // Lo que pide atención se pinta: rojo los problemas, amarillo lo que espera aprobación.
  const stats: { label: string; hint: string; value: number; href: string; tone?: Tone }[] = [
    { label: 'Con problemas', hint: 'Necesitan atención', value: problems, href: '/pendientes#col-problems', tone: problems > 0 ? 'danger' : undefined },
    { label: 'Por aprobar', hint: 'Esperan revisión', value: approval, href: '/pendientes#col-approval', tone: approval > 0 ? 'active' : undefined },
    { label: 'Programadas', hint: 'Próximos 7 días', value: scheduled, href: '/calendar' },
    { label: 'Publicadas', hint: 'Últimos 7 días', value: published, href: '/pendientes#col-published' },
  ]

  // Lo de hoy (en el día de cada marca) y lo siguiente que va a salir.
  const todayPosts = items.filter((i) => dayKeyInTz(i.scheduledAt, i.brand.timezone) === today)
  const doneToday = todayPosts.filter((i) => i.targets.length > 0 && i.targets.every((t) => t.status === 'published')).length
  const next = [...upcoming].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).find((i) => i.targets.some((t) => WAITING.includes(t.status)))
  const nextDay = next ? dayKeyInTz(next.scheduledAt, next.brand.timezone) : null
  const nextWhen = !next ? '' : nextDay === today ? 'hoy' : nextDay === nextDays[0] ? 'mañana' : `el ${dayName.format(new Date(`${nextDay}T12:00:00Z`))}`
  const weekMax = Math.max(...nextDays.map((d) => perDay.get(d)?.count ?? 0), 1)
  const accent = next?.brand.color ?? 'var(--fl-pink)'

  return (
    <div className="relative space-y-4" style={{ '--brand': accent } as React.CSSProperties}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-16 -z-10 h-72 md:-inset-x-4"
        style={{
          background: 'radial-gradient(56% 90% at 32% 0%, color-mix(in srgb, var(--fl-pink) 14%, transparent), transparent 72%), radial-gradient(40% 78% at 82% 8%, color-mix(in srgb, var(--fl-yellow) 8%, transparent), transparent 72%)',
          maskImage: 'linear-gradient(to right, transparent 0%, black 16%, black 86%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 16%, black 86%, transparent 100%)',
        }}
      />

      <header className="relative flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow"><TodayDate /></p>
          <h1 className="mt-1 truncate text-[30px] font-semibold leading-tight tracking-[-0.02em] text-fg sm:text-[36px]">
            Hola, {name}<span className="text-pink">.</span>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2"><QuickActions hrefs={hrefs} /></div>
      </header>

      {connections > 0 && (
        <Notice tone="active" className="relative">
          <Link href="/conexiones" className="hover:underline">{connections === 1 ? '1 conexión necesita' : `${connections} conexiones necesitan`} atención. Ver conexiones →</Link>
        </Notice>
      )}

      <div className="relative grid grid-cols-2 gap-3.5 lg:grid-cols-12">
        <Panel className="col-span-2 flex flex-col lg:col-span-7" style={{ background: 'linear-gradient(180deg, color-mix(in srgb, var(--brand) 8%, transparent), transparent 60%), var(--surface)' }}>
          <PanelTitle aside={todayPosts.length > 0 ? `${doneToday} ya ${doneToday === 1 ? 'salió' : 'salieron'} · ${todayPosts.length - doneToday} por salir` : undefined}>Hoy</PanelTitle>
          <p className="mt-2 flex items-baseline gap-2.5">
            <span className="text-[52px] font-semibold leading-none tracking-[-0.04em] tabular-nums text-fg sm:text-[68px]">{todayPosts.length}</span>
            <span className="text-body text-muted">{todayPosts.length === 1 ? 'publicación' : 'publicaciones'} para hoy</span>
          </p>
          {next ? (
            <Link
              href={next.targets.every((t) => MOVABLE.includes(t.status)) ? `/calendar?editar=${next.postId}` : `/posts/${next.postId}`}
              className="group mt-5 flex items-center gap-3.5 rounded-[16px] bg-surface-2 p-3 transition-colors hover:bg-line/60 lg:mt-auto"
            >
              <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-[12px]" style={{ background: 'linear-gradient(150deg, color-mix(in srgb, var(--brand) 75%, #000), color-mix(in srgb, var(--brand) 25%, #000))' }}>
                {next.thumbUrl && <img src={next.thumbUrl} alt="" className="size-full object-cover" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="eyebrow">Lo siguiente · {nextWhen} a las {timeInTz(next.scheduledAt, next.brand.timezone)}</span>
                <span className="mt-0.5 block truncate text-[15px] font-medium text-fg">{next.caption || next.title || 'Sin texto'}</span>
                <span className="mt-1 flex flex-wrap items-center gap-1.5 text-meta text-muted">
                  <BrandDot color={next.brand.color} />{next.brand.name}
                  <span className="flex items-center gap-1 text-fg-2">{next.targets.map((t, i) => <NetworkIcon key={i} network={t.network} className="size-3.5" />)}</span>
                </span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          ) : (
            <p className="mt-5 rounded-[16px] bg-surface-2 px-4 py-3.5 text-body text-muted lg:mt-auto">
              No hay nada programado en los próximos 7 días. <Link href={hrefs.post} scroll={false} className="text-primary-text hover:underline">Programar una publicación</Link>
            </p>
          )}
        </Panel>

        <div className="col-span-2 grid grid-cols-2 gap-3.5 lg:col-span-5">
          {stats.map((s) => (
            <Link key={s.label} href={s.href} className="group rounded-[22px] focus-visible:outline-offset-2">
              <Panel className={cn('flex h-full flex-col p-4 transition-colors group-hover:border-line-strong', s.tone && STAT_TONE[s.tone])}>
                <h2 className={cn('flex items-center justify-between text-[13.5px] font-medium', s.tone ? VALUE_TONE[s.tone] : 'text-fg-2')}>
                  {s.label}
                  <ChevronRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
                </h2>
                <p className={cn('mt-1.5 text-[34px] font-semibold leading-none tracking-[-0.03em] tabular-nums', s.tone ? VALUE_TONE[s.tone] : 'text-fg')}>{s.value}</p>
                <p className="mt-auto truncate pt-2 text-meta text-muted">{s.hint}</p>
              </Panel>
            </Link>
          ))}
        </div>

        <section className="col-span-2 space-y-2 lg:col-span-7">
          <h2 className="px-1 text-[13.5px] font-medium text-fg-2">Agenda de hoy</h2>
          <DayTimeline entries={entries} newPostHref={hrefs.post} />
        </section>

        <div className="col-span-2 space-y-3.5 lg:col-span-5 lg:pt-7">
          <Panel>
            <PanelTitle aside={<Link href="/calendar" className="text-info-text hover:underline">Ver calendario</Link>}>Próximos 7 días</PanelTitle>
            <div className="mt-4 grid grid-cols-7 gap-1.5">
              {nextDays.map((day) => {
                const d = perDay.get(day)
                const count = d?.count ?? 0
                return (
                  <Link key={day} href={`/calendar?vista=semana&dia=${day}`} className="group flex flex-col items-center gap-1.5" title={`${count} ${count === 1 ? 'publicación' : 'publicaciones'}`}>
                    <span className={cn('text-[13px] font-semibold tabular-nums', count ? 'text-fg' : 'text-muted')}>{count}</span>
                    <span className="flex h-16 w-full items-end overflow-hidden rounded-[9px] bg-surface-2">
                      <span
                        className="w-full rounded-[9px] transition-opacity group-hover:opacity-80"
                        style={{ height: count ? `${Math.max(14, (count / weekMax) * 100)}%` : 0, background: d?.colors.length === 1 ? d.colors[0] : 'linear-gradient(180deg, var(--fl-pink), color-mix(in srgb, var(--fl-pink) 55%, #000))' }}
                      />
                    </span>
                    <span className="text-badge uppercase text-muted">{weekday.format(new Date(`${day}T12:00:00Z`))}</span>
                  </Link>
                )
              })}
            </div>
          </Panel>

          {week && (
            <Link href="/estadisticas?periodo=7" className="group block rounded-[22px]">
              <Panel className="transition-colors group-hover:border-line-strong">
                <PanelTitle aside={`${week.posts} ${week.posts === 1 ? 'publicación' : 'publicaciones'}`}>Vistas de los últimos 7 días</PanelTitle>
                <div className="mt-2 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[34px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-fg">{formatCount(week.views)}</p>
                    <div className="mt-2 flex items-center gap-2 text-meta text-muted"><Delta percent={week.percent} />{week.percent !== null && 'contra la semana anterior'}</div>
                  </div>
                  <Sparkline values={week.trend} color="var(--fl-pink)" fill className="h-12 w-32 shrink-0" />
                </div>
              </Panel>
            </Link>
          )}

          <Link href="/bandeja" className="group flex items-center gap-3 rounded-[22px] border border-line bg-surface px-5 py-4 transition-colors hover:border-line-strong">
            <span className={cn('grid size-9 shrink-0 place-items-center rounded-[12px]', comments > 0 ? 'bg-primary-soft text-primary-text' : 'bg-surface-2 text-muted')}><MessagesSquare className="size-4" aria-hidden /></span>
            <span className="flex-1 text-body text-fg">{comments > 0 ? `${comments} ${comments === 1 ? 'comentario nuevo' : 'comentarios nuevos'}` : 'Sin comentarios nuevos'}</span>
            <ChevronRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>

          <Panel>
            <PanelTitle aside={<Link href="/pautas" className="text-info-text hover:underline">Ver pautas</Link>}><span className="inline-flex items-center gap-1.5"><Wallet className="size-3.5" aria-hidden />Pautas corriendo</span></PanelTitle>
            {livePautas.length === 0 ? (
              <p className="mt-3 text-body text-muted">No hay pautas activas. <Link href="/pautas/nueva" className="text-primary-text hover:underline">Crear una</Link></p>
            ) : (
              <ul className="mt-2 divide-y divide-line">
                {livePautas.slice(0, 5).map((p) => {
                  const share = p.budget && p.cost !== null ? Math.round((p.cost / p.budget) * 100) : null
                  return (
                    <li key={p.id}>
                      <Link href={`/pautas/${p.id}`} className="-mx-2 block space-y-2 rounded-[12px] px-2 py-2.5 hover:bg-line/30">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5 text-body text-fg">{p.color && <BrandDot color={p.color} />}<span className="truncate">{p.name}</span></span>
                          <span className="shrink-0 text-meta tabular-nums text-fg-2">{exactMoney(p.cost, p.currency)}{p.budget !== null && <span className="text-muted"> / {exactMoney(p.budget, p.currency)}</span>}</span>
                        </div>
                        {share !== null && (
                          <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                            <div className={cn('h-full rounded-full', share > 100 ? 'bg-danger-text' : share >= 80 ? 'bg-active-text' : 'bg-pink')} style={{ width: `${Math.min(100, share)}%` }} />
                          </div>
                        )}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>
      {elegir && brands.length > 1 && (elegir === 'publicacion' || elegir === 'archivos') && (
        <BrandPickerModal
          closeHref="/hoy"
          options={brands.map((b) => ({ id: b.id, name: b.name, color: b.color, href: `/brands/${b.id}/${elegir === 'publicacion' ? 'posts/new' : 'media'}` }))}
        />
      )}
    </div>
  )
}
