import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { signOut } from './actions'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!isMember) redirect('/login?error=no-autorizado')

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <nav className="flex gap-4 font-medium">
          <Link href="/brands">Marcas</Link>
        </nav>
        <form action={signOut} className="flex items-center gap-3 text-sm text-gray-600">
          <span>{user.email}</span>
          <button className="underline">Salir</button>
        </form>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
    </div>
  )
}
