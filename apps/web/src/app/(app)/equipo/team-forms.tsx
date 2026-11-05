'use client'

import { useActionState, useState, useTransition } from 'react'
import { UserMinus } from 'lucide-react'
import { Badge, Button, Field, Input, Notice } from '@/components/ui'
import { addTeamMember, removeTeamMember, type TeamFormState } from './actions'

export function AddMemberForm() {
  const [state, action, pending] = useActionState<TeamFormState, FormData>(addTeamMember, {})
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field label="Nombre">
        <Input name="name" maxLength={60} placeholder="Ana Pérez" />
      </Field>
      <Field label="Correo">
        <Input name="email" type="email" required placeholder="ana@freeleads.io" />
      </Field>
      <Button type="submit" variant="primary" size="lg" disabled={pending}>{pending ? 'Guardando…' : 'Dar acceso'}</Button>
      {state.error && <Notice className="sm:col-span-3">{state.error}</Notice>}
      {state.saved && <Badge tone="success">Guardado. Ya puede entrar con su correo.</Badge>}
    </form>
  )
}

export function RemoveMemberButton({ email, name }: { email: string; name: string }) {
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
        onClick={() => confirm(`¿Quitar el acceso de ${name}?`) && start(async () => setError((await removeTeamMember(email)).error ?? null))}
      >
        <UserMinus aria-hidden />Quitar
      </Button>
    </span>
  )
}
