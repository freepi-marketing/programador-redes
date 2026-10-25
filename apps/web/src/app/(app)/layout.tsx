import Link from 'next/link'
import { redirect } from 'next/navigation'
import { countPending } from '@/lib/posts/queries'
import { createClient } from '@/lib/supabase/server'
import { signOut } from './actions'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!isMember) redirect('/auth/signout')
  const pending = await countPending()

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <nav className="flex gap-4 font-medium">
          <Link href="/calendar">Calendario</Link>
          <Link href="/pendientes" className="flex items-center gap-1">
            Pendientes
            {pending > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs text-white">{pending}</span>}
          </Link>
          <Link href="/brands">Marcas</Link>
        </nav>
        <form action={signOut} className="flex items-center gap-3 text-sm text-gray-600">
          <span>{user.email}</span>
          <button className="underline">Salir</button>
        </form>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  )
}
