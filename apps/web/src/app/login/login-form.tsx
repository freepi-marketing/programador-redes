'use client'

import { useActionState } from 'react'
import { Button, Field, Input, Notice } from '@/components/ui'
import { requestMagicLink, type LoginState } from './actions'

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(requestMagicLink, { status: 'idle' })
  return (
    <form action={action} className="space-y-4">
      <Field label="Correo">
        <Input name="email" type="email" required placeholder="tu@correo.com" autoComplete="email" />
      </Field>
      <Button type="submit" variant="primary" size="lg" disabled={pending} className="w-full">
        {pending ? 'Enviando…' : 'Enviarme link de acceso'}
      </Button>
      {state.message && <Notice tone={state.status === 'error' ? 'danger' : 'success'}>{state.message}</Notice>}
    </form>
  )
}
