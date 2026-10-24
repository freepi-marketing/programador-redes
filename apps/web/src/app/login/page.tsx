import { LoginForm } from './login-form'

const ERRORS: Record<string, string> = {
  'no-autorizado': 'Tu correo no está en la lista del equipo.',
  link: 'El link no es válido o ya venció. Pide uno nuevo.',
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  return (
    <main className="mx-auto mt-24 max-w-sm space-y-6 px-4">
      <h1 className="text-2xl font-semibold">Programador</h1>
      {error && ERRORS[error] && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{ERRORS[error]}</p>}
      <LoginForm />
    </main>
  )
}
