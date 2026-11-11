import { Badge, Card, ListRow, PageHeader } from '@/components/ui'
import { loadTeam } from '@/lib/planning/queries'
import { AddMemberForm, RemoveMemberButton } from './team-forms'

export default async function TeamPage() {
  const team = await loadTeam()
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
    </div>
  )
}
