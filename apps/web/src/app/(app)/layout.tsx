import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { parseTeamRole } from '@/lib/auth/roles'
import { countNewComments } from '@/lib/comments/queries'
import { countNewDmConversations } from '@/lib/messages/service'
import { loadMetaQuota, loadPostDays, loadStorageBytes, type MetaQuotaSnapshot } from '@/lib/posts/days'
import { countPending, loadBrands } from '@/lib/posts/queries'
import { createClient } from '@/lib/supabase/server'
import { parseSidebarCollapsed, parseTheme, SIDEBAR_COOKIE, THEME_COOKIE } from '@/lib/theme'
import { dayKeyInTz, TEAM_TZ } from '@/lib/time'
import { gridRangeIso } from '@/lib/ui/day'
import { ConfirmProvider } from '@/components/ui'
import { MobileTabBar } from './mobile-tabbar'
import { Sidebar } from './sidebar'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: rawRole } = await supabase.rpc('team_role')
  const role = parseTeamRole(rawRole)
  if (!role) redirect('/auth/signout')

  // Mes del equipo para el calendario chico; el navegador lo corrige si es otro.
  const [year, month] = dayKeyInTz(new Date().toISOString(), TEAM_TZ).split('-').map(Number)
  const range = gridRangeIso(year!, month!)
  const isPautasOnly = role === 'pautas'
  const emptyQuota: MetaQuotaSnapshot = { peakPct: 0, callCount: 0, totalCpuTime: 0, totalTime: 0, updatedAt: null, pausedUntil: null, queuedDms: 0 }
  const [pending, newComments, newDms, brands, postDays, storageBytes, metaQuota] = isPautasOnly
    ? [0, 0, 0, [], [], 0, emptyQuota]
    : await Promise.all([
        countPending(),
        countNewComments(),
        countNewDmConversations(),
        loadBrands(),
        loadPostDays(range.from, range.to),
        loadStorageBytes(),
        loadMetaQuota(),
      ])
  const totalInboxUnread = newComments + newDms
  const jar = await cookies()
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value)
  const collapsed = parseSidebarCollapsed(jar.get(SIDEBAR_COOKIE)?.value)

  return (
    <ConfirmProvider>
      <div className="flex min-h-screen gap-3 p-3">
        {/* useSearchParams en el sidebar necesita Suspense. */}
        <Suspense fallback={<div className={collapsed ? 'hidden w-16 shrink-0 md:block' : 'hidden w-64 shrink-0 md:block'} />}>
          <Sidebar
            email={user.email ?? ''}
            role={role}
            pending={pending}
            newComments={totalInboxUnread}
            brands={brands.map((b) => ({ id: b.id, name: b.name, color: b.color }))}
            theme={theme}
            initialCollapsed={collapsed}
            calendar={{ year: year!, month: month!, days: postDays }}
            storageBytes={storageBytes}
            metaQuota={metaQuota}
          />
        </Suspense>
        <main className="min-w-0 flex-1 px-1 pb-24 pt-2 md:px-4 md:pb-8">{children}</main>
        <MobileTabBar role={role} pending={pending} newComments={totalInboxUnread} theme={theme} />
      </div>
    </ConfirmProvider>
  )
}
