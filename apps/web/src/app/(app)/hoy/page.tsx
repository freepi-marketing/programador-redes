import Link from 'next/link'
import { Card, PageHeader } from '@/components/ui'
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

  const [profile, brands, items, planning, scheduled, approval, problems, published] = await Promise.all([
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
  ])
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

  const stats = [
    { label: 'Programadas', hint: 'Próximos 7 días', value: scheduled, href: '/calendar' },
    { label: 'Por aprobar', hint: 'Esperan revisión', value: approval, href: '/pendientes#col-approval' },
    { label: 'Con problemas', hint: 'Necesitan atención', value: problems, href: '/pendientes#col-problems' },
    { label: 'Publicadas', hint: 'Últimos 7 días', value: published, href: '/pendientes#col-published' },
  ]

  return (
    <div className="space-y-5">
      <PageHeader title={`Hola, ${name}`} subtitle={<TodayDate />} actions={<QuickActions hrefs={hrefs} />} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className="group rounded-row focus-visible:outline-offset-2">
            <Card className="space-y-1.5 px-4 py-3 group-hover:border-line-strong">
              <p className="eyebrow">{s.label}</p>
              <p className="text-stat text-fg">{s.value}</p>
              <p className="truncate text-meta text-muted">{s.hint}</p>
            </Card>
          </Link>
        ))}
      </div>
      <section className="space-y-2">
        <h2 className="eyebrow px-1">Agenda de hoy</h2>
        <DayTimeline entries={entries} newPostHref={hrefs.post} />
      </section>
      {elegir && brands.length > 1 && (elegir === 'publicacion' || elegir === 'archivos') && (
        <BrandPickerModal
          closeHref="/hoy"
          options={brands.map((b) => ({ id: b.id, name: b.name, color: b.color, href: `/brands/${b.id}/${elegir === 'publicacion' ? 'posts/new' : 'media'}` }))}
        />
      )}
    </div>
  )
}
