import Link from 'next/link'
import { ChevronRight, MessagesSquare, Wallet } from 'lucide-react'
import { BrandDot, Card, Notice, PageHeader } from '@/components/ui'
import { connectionsNeedingAttention } from '@/lib/connections/queries'
import { countNewComments } from '@/lib/comments/queries'
import { pautaStatus } from '@/lib/pautas/calc'
import { loadPautas } from '@/lib/pautas/queries'
import { exactMoney } from '@/lib/planning/spend'
import { dayKeyInTz } from '@/lib/time'
import { cn } from '@/lib/ui/cn'
import type { Tone } from '@/lib/ui/tone'
import { loadPlanning } from '@/lib/planning/queries'
import { loadBrands, loadCalendar } from '@/lib/posts/queries'
import type { TargetStatus } from '@/lib/posts/status'
import { createClient } from '@/lib/supabase/server'
import { BrandPickerModal } from '../calendar/brand-picker-modal'
import { DayTimeline, type TimelineEntry } from './day-timeline'
import { QuickActions } from './quick-actions'
import { TodayDate } from './today-date'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const MOVABLE: TargetStatus[] = ['draft', 'scheduled', 'pending_approval', 'failed', 'expired', 'paused']
const PROBLEMS: TargetStatus[] = ['failed', 'expired', 'paused', 'needs_review']
const TEAM_TZ = 'America/Mexico_City'
const weekday = new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })
const STAT_TONE: Partial<Record<Tone, string>> = { danger: 'border-danger-text/40 bg-danger-soft', active: 'border-active-text/40 bg-active-soft' }
const VALUE_TONE: Partial<Record<Tone, string>> = { danger: 'text-danger-text', active: 'text-active-text' }

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ elegir?: string }> }) {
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
  const targets = () => supabase.from('post_targets').select('id, posts!inner(scheduled_at)', { count: 'exact', head: true })

  const [profile, brands, items, planning, scheduled, approval, problems, published, upcoming, comments, pautas, connections] = await Promise.all([
    supabase.from('team_profiles').select('display_name').eq('email', email).maybeSingle(),
    loadBrands(),
    loadCalendar(fromIso, toIso),
    loadPlanning({
      fromIso, toIso, fromDay: fromIso.slice(0, 10), toDay: toIso.slice(0, 10),
      include: { activities: true, campaigns: false, ads: false },
    }),
    count(targets().eq('status', 'scheduled').gte('posts.scheduled_at', nowIso).lt('posts.scheduled_at', weekAhead)),
    count(supabase.from('post_targets').select('id', { count: 'exact', head: true }).eq('status', 'pending_approval')),
    count(supabase.from('post_targets').select('id', { count: 'exact', head: true }).in('status', PROBLEMS)),
    count(supabase.from('post_targets').select('id', { count: 'exact', head: true }).eq('status', 'published').gte('published_at', weekAgo)),
    loadCalendar(nowIso, weekAhead),
    countNewComments(),
    loadPautas(),
    // Si falla, Hoy se ve igual: solo sin el aviso.
    connectionsNeedingAttention(now).catch(() => 0),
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

  return (
    <div className="space-y-5">
      <PageHeader title={`Hola, ${name}`} subtitle={<TodayDate />} actions={<QuickActions hrefs={hrefs} />} />
      {connections > 0 && (
        <Notice tone="active">
          <Link href="/conexiones" className="hover:underline">{connections === 1 ? '1 conexión necesita' : `${connections} conexiones necesitan`} atención. Ver conexiones →</Link>
        </Notice>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className="group rounded-row focus-visible:outline-offset-2">
            <Card className={cn('flex h-full items-end justify-between gap-2 px-4 py-3 transition-colors group-hover:border-line-strong', s.tone && STAT_TONE[s.tone])}>
              <div className="min-w-0 space-y-1.5">
                <p className={cn('eyebrow', s.tone && VALUE_TONE[s.tone])}>{s.label}</p>
                <p className={cn('font-mono text-stat tabular-nums', s.tone ? VALUE_TONE[s.tone] : 'text-fg')}>{s.value}</p>
                <p className="truncate text-meta text-muted">{s.hint}</p>
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Card>
          </Link>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="space-y-2">
          <h2 className="eyebrow px-1">Agenda de hoy</h2>
          <DayTimeline entries={entries} newPostHref={hrefs.post} />
        </section>
        <div className="space-y-5">
          <section className="space-y-2">
            <h2 className="eyebrow px-1">Próximos 7 días</h2>
            <Card className="grid grid-cols-7 divide-x divide-line overflow-hidden">
              {nextDays.map((day) => {
                const d = perDay.get(day)
                return (
                  <Link key={day} href={`/calendar?vista=semana&dia=${day}`} className="flex flex-col items-center gap-1 px-1 py-2.5 hover:bg-line/30" title={`${d?.count ?? 0} publicaciones`}>
                    <span className="text-badge uppercase text-muted">{weekday.format(new Date(`${day}T12:00:00Z`))}</span>
                    <span className={cn('font-mono text-section tabular-nums', d ? 'text-fg' : 'text-muted')}>{d?.count ?? 0}</span>
                    <span className="flex h-1.5 gap-0.5">{(d?.colors ?? []).slice(0, 3).map((c) => <span key={c} className="size-1.5 rounded-full" style={{ background: c }} />)}</span>
                  </Link>
                )
              })}
            </Card>
          </section>
          <Link href="/bandeja" className="group flex items-center gap-3 rounded-row border border-line bg-surface px-4 py-3 hover:border-line-strong">
            <MessagesSquare className={cn('size-5', comments > 0 ? 'text-primary-text' : 'text-muted')} aria-hidden />
            <span className="flex-1 text-body text-fg">{comments > 0 ? `${comments} ${comments === 1 ? 'comentario nuevo' : 'comentarios nuevos'}` : 'Sin comentarios nuevos'}</span>
            <ChevronRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
          <section className="space-y-2">
            <h2 className="eyebrow flex items-center gap-1.5 px-1"><Wallet className="size-3.5" aria-hidden />Pautas corriendo</h2>
            {livePautas.length === 0 ? (
              <p className="rounded-row border border-dashed border-line-strong px-4 py-4 text-meta text-muted">No hay pautas activas. <Link href="/pautas/nueva" className="text-pink hover:underline">Crear una</Link></p>
            ) : (
              <Card className="divide-y divide-line overflow-hidden">
                {livePautas.slice(0, 5).map((p) => {
                  const share = p.budget && p.cost !== null ? Math.round((p.cost / p.budget) * 100) : null
                  return (
                    <Link key={p.id} href={`/pautas/${p.id}`} className="block space-y-1.5 px-4 py-2.5 hover:bg-line/30">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5 text-body text-fg">{p.color && <BrandDot color={p.color} />}<span className="truncate">{p.name}</span></span>
                        <span className="shrink-0 font-mono text-meta tabular-nums text-fg-2">{exactMoney(p.cost, p.currency)}{p.budget !== null && <span className="text-muted"> / {exactMoney(p.budget, p.currency)}</span>}</span>
                      </div>
                      {share !== null && (
                        <div className="h-1 overflow-hidden rounded-full bg-line">
                          <div className={cn('h-full rounded-full', share > 100 ? 'bg-danger-text' : share >= 80 ? 'bg-active-text' : 'bg-pink')} style={{ width: `${Math.min(100, share)}%` }} />
                        </div>
                      )}
                    </Link>
                  )
                })}
              </Card>
            )}
          </section>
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
