'use client'

import { useActionState } from 'react'
import { Button, Field, Input, Notice } from '@/components/ui'
import { requestPasswordLink, signInWithPassword, type LoginState } from './actions'

const idle: LoginState = { status: 'idle' }

export function LoginForm({ next }: { next: string | null }) {
  const [signIn, signInAction, signingIn] = useActionState<LoginState, FormData>(signInWithPassword, idle)
  const [link, linkAction, sending] = useActionState<LoginState, FormData>(requestPasswordLink, idle)
  const pending = signingIn || sending
  const email = link.email ?? signIn.email

  return (
    <form action={signInAction} className="space-y-4">
      {next && <input type="hidden" name="next" value={next} />}
      <Field label="Correo">
        <Input key={email} name="email" type="email" required defaultValue={email} placeholder="tu@correo.com" autoComplete="email" />
      </Field>
      <Field label="Contraseña">
        <Input name="password" type="password" placeholder="Tu contraseña" autoComplete="current-password" />
      </Field>
      <Button type="submit" variant="primary" size="lg" disabled={pending} className="w-full">
        {signingIn ? 'Entrando…' : 'Entrar'}
      </Button>
      {/* Mismo formulario: usa el correo de arriba y manda el link para crear o recuperar la contraseña. */}
      <Button type="submit" variant="ghost" formAction={linkAction} formNoValidate disabled={pending} className="w-full">
        {sending ? 'Enviando…' : 'Primera vez u olvidé mi contraseña'}
      </Button>
      {signIn.message && <Notice tone="danger">{signIn.message}</Notice>}
      {link.message && <Notice tone={link.status === 'error' ? 'danger' : 'success'}>{link.message}</Notice>}
    </form>
  )
}
