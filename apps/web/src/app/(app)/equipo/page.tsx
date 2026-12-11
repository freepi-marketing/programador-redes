import { Badge, Card, ListRow, PageHeader } from '@/components/ui'
import { requireRole } from '@/lib/auth/server-role'
import { loadClaudeActivity } from '@/lib/claude-activity'
import { loadTeam } from '@/lib/planning/queries'
import { createClient } from '@/lib/supabase/server'
import { TEAM_TZ } from '@/lib/time'
import { AddMemberForm, RemoveMemberButton, RoleSelect } from './team-forms'

export default async function TeamPage() {
  await requireRole(['admin'])
  const supabase = await createClient()
  const [{ data: { user } }, team, activity] = await Promise.all([
    supabase.auth.getUser(),
    loadTeam(),
    loadClaudeActivity(),
  ])
  const myEmail = (user?.email ?? '').toLowerCase()
  const nameOf = new Map(team.map((m) => [m.email, m.name]))
  return (
    <div className="space-y-6">
      <PageHeader title="Equipo" subtitle="Quién puede entrar al panel, qué rol tiene y quién aparece como responsable." />
      <Card className="max-w-3xl rounded-[22px] p-5">
        <AddMemberForm />
      </Card>
      <ul className="max-w-3xl space-y-2">
        {team.map((m) => {
          const isSelf = m.email.toLowerCase() === myEmail
          return (
            <li key={m.email}>
              <ListRow
                thumb={<span className="text-group text-fg">{m.name.slice(0, 1).toUpperCase()}</span>}
                title={m.name}
                meta={m.email}
                aside={
                  <>
                    <RoleSelect email={m.email} role={m.role} isSelf={isSelf} />
                    <Badge tone={m.joined ? 'success' : 'neutral'}>{m.joined ? 'Activo' : 'Sin entrar todavía'}</Badge>
                    {!isSelf && <RemoveMemberButton email={m.email} name={m.name} />}
                  </>
                }
              />
            </li>
          )
        })}
      </ul>
      <section className="max-w-3xl space-y-3">
        <h2 className="text-group text-fg">Actividad de Claude</h2>
        <p className="text-meta text-muted">Lo que Claude cambió en el Planner en los últimos 30 días.</p>
        {activity.length === 0 ? (
          <p className="text-meta text-muted">Todavía no hay actividad.</p>
        ) : (
          <ul className="space-y-2">
            {activity.map((a) => (
              <li key={a.id}>
                <ListRow
                  thumb={<span className="text-group text-fg">C</span>}
                  title={a.line}
                  meta={`${nameOf.get(a.who) ?? a.who} · ${new Date(a.at).toLocaleString('es-MX', { timeZone: TEAM_TZ, dateStyle: 'medium', timeStyle: 'short' })}`}
                  aside={<Badge tone={a.result === 'ok' ? 'success' : a.result === 'rejected' ? 'neutral' : 'danger'}>{a.result === 'ok' ? 'Hecho' : a.result === 'rejected' ? 'Rechazado' : 'Error'}</Badge>}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
