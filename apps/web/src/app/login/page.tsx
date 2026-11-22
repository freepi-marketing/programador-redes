import { Notice, Wordmark } from '@/components/ui'
import { safeNext } from '@/lib/safe-next'
import { LoginForm } from './login-form'

const ERRORS: Record<string, string> = {
  'no-autorizado': 'Tu correo no está en la lista del equipo.',
  link: 'El link no es válido o ya venció. Pide uno nuevo.',
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6 rounded-float border border-line bg-surface p-6 shadow-pop">
        <Wordmark />
        <div className="space-y-1">
          <h1 className="text-title text-fg">Entra a Planner</h1>
          <p className="text-subtitle text-muted">Con tu correo del equipo y tu contraseña.</p>
        </div>
        {error && ERRORS[error] && <Notice>{ERRORS[error]}</Notice>}
        <LoginForm next={safeNext(next)} />
      </div>
    </main>
  )
}
