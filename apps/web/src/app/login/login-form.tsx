'use client'

import { useActionState } from 'react'
import { requestMagicLink, type LoginState } from './actions'

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(requestMagicLink, { status: 'idle' })
  return (
    <form action={action} className="space-y-3">
      <input
        name="email" type="email" required placeholder="tu@correo.com" autoComplete="email"
        className="w-full rounded-md border px-3 py-2"
      />
      <button disabled={pending} className="w-full rounded-md bg-black px-3 py-2 text-white disabled:opacity-50">
        {pending ? 'Enviando…' : 'Enviarme link de acceso'}
      </button>
      {state.message && (
        <p className={state.status === 'error' ? 'text-sm text-red-600' : 'text-sm text-green-700'}>{state.message}</p>
      )}
    </form>
  )
}
