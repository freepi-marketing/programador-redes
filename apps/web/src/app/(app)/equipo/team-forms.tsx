'use client'

import { useActionState, useState, useTransition } from 'react'
import { UserMinus } from 'lucide-react'
import { Badge, Button, Field, Input, Notice, Select, useConfirm } from '@/components/ui'
import { TEAM_ROLES, type TeamRole } from '@/lib/auth/roles'
import { addTeamMember, removeTeamMember, setTeamMemberRole, type TeamFormState } from './actions'

export function AddMemberForm() {
  const [state, action, pending] = useActionState<TeamFormState, FormData>(addTeamMember, {})
  return (
    <div className="space-y-3">
      <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_160px_auto] sm:items-end">
        <Field label="Nombre">
          <Input name="name" maxLength={60} placeholder="Ana Pérez" />
        </Field>
        <Field label="Correo">
          <Input name="email" type="email" required placeholder="ana@freeleads.io" />
        </Field>
        <Field label="Rol">
          <Select name="role" defaultValue="community">
            {TEAM_ROLES.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </Select>
        </Field>
        <Button type="submit" variant="primary" size="lg" disabled={pending}>{pending ? 'Guardando…' : 'Dar acceso'}</Button>
        {state.error && <Notice className="sm:col-span-4">{state.error}</Notice>}
        {state.saved && <Badge tone="success">Guardado. Ya puede entrar con su correo.</Badge>}
      </form>
      <ul className="space-y-1 border-t border-line pt-3 text-meta text-muted">
        {TEAM_ROLES.map((r) => (
          <li key={r.id}><span className="font-medium text-fg-2">{r.label}:</span> {r.description}</li>
        ))}
      </ul>
    </div>
  )
}

export function RoleSelect({ email, role, isSelf }: { email: string; role: TeamRole; isSelf: boolean }) {
  const [current, setCurrent] = useState<TeamRole>(role)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="inline-flex items-center gap-1.5">
      <Select
        aria-label={`Rol de ${email}`}
        value={current}
        disabled={pending || isSelf}
        title={isSelf ? 'Tu rol actual de administrador' : 'Cambiar rol'}
        className="h-8 w-auto text-meta"
        onChange={(e) => {
          const next = e.target.value as TeamRole
          setCurrent(next)
          setError(null)
          start(async () => {
            const res = await setTeamMemberRole(email, next)
            if (res.error) {
              setCurrent(role)
              setError(res.error)
            }
          })
        }}
      >
        {TEAM_ROLES.map((r) => (
          <option key={r.id} value={r.id}>{r.label}</option>
        ))}
      </Select>
      {error && <span className="text-meta text-danger-text">{error}</span>}
    </span>
  )
}

export function RemoveMemberButton({ email, name }: { email: string; name: string }) {
  const { confirm } = useConfirm()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="flex items-center gap-2">
      {error && <span className="text-meta text-danger-text">{error}</span>}
      <Button
        size="sm"
        variant="ghost"
        className="text-muted hover:bg-danger-soft hover:text-danger-text"
        disabled={pending}
        onClick={async () => {
          const ok = await confirm({
            title: '¿Quitar acceso al equipo?',
            message: 'Esta persona ya no podrá iniciar sesión en el Planner.',
            details: [
              { label: 'Miembro', value: name },
              { label: 'Correo', value: email },
            ],
            confirmLabel: 'Quitar acceso',
            tone: 'danger',
          })
          if (ok) start(async () => setError((await removeTeamMember(email)).error ?? null))
        }}
      >
        <UserMinus aria-hidden />Quitar
      </Button>
    </span>
  )
}
