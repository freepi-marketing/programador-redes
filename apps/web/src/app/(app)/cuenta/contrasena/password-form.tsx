'use client'

import { useActionState } from 'react'
import { Button, ButtonLink, Field, Input, Notice } from '@/components/ui'
import { MIN_PASSWORD } from '@/lib/auth/password'
import { savePassword, type PasswordState } from './actions'

export function PasswordForm() {
  const [state, action, pending] = useActionState<PasswordState, FormData>(savePassword, {})
  if (state.saved) {
    return (
      <div className="space-y-4">
        <Notice tone="success">Contraseña guardada. La próxima vez entra con tu correo y esta contraseña.</Notice>
        <ButtonLink href="/calendar" variant="primary">Ir al calendario</ButtonLink>
      </div>
    )
  }
  return (
    <form action={action} className="space-y-4">
      <Field label="Contraseña nueva" hint={`Al menos ${MIN_PASSWORD} caracteres.`}>
        <Input name="password" type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" />
      </Field>
      <Field label="Repítela">
        <Input name="confirm" type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" />
      </Field>
      <Button type="submit" variant="primary" size="lg" disabled={pending} className="w-full">{pending ? 'Guardando…' : 'Guardar contraseña'}</Button>
      {state.error && <Notice>{state.error}</Notice>}
    </form>
  )
}
