import { Badge, Card, ListRow, PageHeader } from '@/components/ui'
import { loadClaudeActivity } from '@/lib/claude-activity'
import { TEAM_TZ } from '@/lib/time'
import { loadTeam } from '@/lib/planning/queries'
import { AddMemberForm, RemoveMemberButton } from './team-forms'

export default async function TeamPage() {
  const [team, activity] = await Promise.all([loadTeam(), loadClaudeActivity()])
  const nameOf = new Map(team.map((m) => [m.email, m.name]))
  return (
    <div className="space-y-6">
      <PageHeader title="Equipo" subtitle="Quién puede entrar al panel y aparece como responsable." />
      <Card className="max-w-3xl rounded-[22px] p-5">
        <AddMemberForm />
      </Card>
      <ul className="max-w-3xl space-y-2">
        {team.map((m) => (
          <li key={m.email}>
            <ListRow
              thumb={<span className="text-group text-fg">{m.name.slice(0, 1).toUpperCase()}</span>}
              title={m.name}
              meta={m.email}
              aside={
                <>
                  <Badge tone={m.joined ? 'success' : 'neutral'}>{m.joined ? 'Activo' : 'Sin entrar todavía'}</Badge>
                  <RemoveMemberButton email={m.email} name={m.name} />
                </>
              }
            />
          </li>
        ))}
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
