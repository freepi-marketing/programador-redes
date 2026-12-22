'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Building2, CalendarDays, ChartNoAxesColumn, ChevronsLeft, ChevronsRight, Inbox, LogOut, MessagesSquare, PlugZap, Sun, Trash2, UsersRound, Wallet } from 'lucide-react'
import { BrandDot, Wordmark } from '@/components/ui'
import { canAccessRoute, defaultHome, ROLE_LABEL, type TeamRole } from '@/lib/auth/roles'
import type { Theme } from '@/lib/theme'
import { cn } from '@/lib/ui/cn'
import { brandHref, isNavActive } from '@/lib/ui/nav'
import { setSidebarCollapsed } from '../theme-actions'
import { signOut } from './actions'
import type { MetaQuotaSnapshot } from '@/lib/posts/days'
import { MetaQuotaMeter } from './meta-quota-meter'
import { MiniCalendar } from './mini-calendar'
import { SidebarToday } from './sidebar-today'
import { StorageMeter } from './storage-meter'
import { ThemeToggle } from './theme-toggle'

export interface NavBrand {
  id: string
  name: string
  color: string
}

export const NAV = [
  { href: '/hoy', label: 'Hoy', icon: Sun },
  { href: '/calendar', label: 'Calendario', icon: CalendarDays },
  { href: '/pendientes', label: 'Pendientes', icon: Inbox },
  { href: '/bandeja', label: 'Bandeja', icon: MessagesSquare },
  { href: '/estadisticas', label: 'Estadísticas', icon: ChartNoAxesColumn },
  { href: '/pautas', label: 'Pautas', icon: Wallet },
  { href: '/brands', label: 'Marcas', icon: Building2 },
  { href: '/conexiones', label: 'Conexiones', icon: PlugZap },
  { href: '/equipo', label: 'Equipo', icon: UsersRound },
  { href: '/papelera', label: 'Papelera', icon: Trash2 },
] as const

const ITEM = 'relative flex h-[35px] shrink-0 items-center gap-2.5 rounded-ctrl border border-transparent text-body font-medium'
const ACTIVE = 'bg-nav-active text-nav-active-text before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-pink'
const IDLE = 'text-fg-2 hover:bg-line/40 hover:text-fg'

export function Sidebar({ email, role, pending, newComments, brands, theme, initialCollapsed, calendar, storageBytes, metaQuota }: {
  email: string
  role: TeamRole
  pending: number
  newComments: number
  brands: NavBrand[]
  theme: Theme
  initialCollapsed: boolean
  calendar: { year: number; month: number; days: string[] }
  storageBytes: number
  metaQuota: MetaQuotaSnapshot
}) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [collapsed, setCollapsed] = useState(initialCollapsed)
  const [, start] = useTransition()
  const currentBrand = pathname === '/calendar' ? searchParams.get('marca') : undefined
  const counters: Record<string, number> = { '/pendientes': pending, '/bandeja': newComments }
  const visibleNav = NAV.filter((n) => canAccessRoute(role, n.href))
  const isPautasOnly = role === 'pautas'
  const home = defaultHome(role)

  function toggleCollapsed() {
    setCollapsed(!collapsed)
    start(() => setSidebarCollapsed(!collapsed))
  }

  return (
    <aside
      className={cn(
        // En pantallas bajas el menú entero se desplaza para que la lista de marcas no quede en cero.
        'sticky top-3 hidden h-[calc(100vh-24px)] shrink-0 flex-col gap-1 overflow-y-auto rounded-side border border-line bg-surface p-3 shadow-float md:flex',
        collapsed ? 'w-16 items-center' : 'w-64',
      )}
    >
      <div className={cn('mb-1 flex items-center px-1 pt-1', collapsed ? 'justify-center' : 'justify-between')}>
        <Link href={home} aria-label="Planner"><Wordmark compact={collapsed} /></Link>
      </div>

      {!isPautasOnly && <SidebarToday compact={collapsed} />}
      {!isPautasOnly && !collapsed && (
        <MiniCalendar initialMonth={{ year: calendar.year, month: calendar.month }} initialDays={calendar.days} brandId={currentBrand ?? null} />
      )}

      {!collapsed && <p className="eyebrow px-3 pb-1">{isPautasOnly ? 'Secciones' : 'Publicar'}</p>}
      {visibleNav.map(({ href, label, icon: Icon }) => {
        const active = isNavActive(pathname, href)
        return (
          <Link key={href} href={href} title={label} aria-current={active ? 'page' : undefined} className={cn(ITEM, active ? ACTIVE : IDLE, collapsed ? 'w-10 justify-center' : 'px-3')}>
            <Icon className="size-4 shrink-0" aria-hidden />
            {!collapsed && <span className="flex-1">{label}</span>}
            {counters[href] > 0 && (
              <span className={cn('rounded-badge bg-primary-soft px-1.5 text-badge leading-4 text-primary-text', collapsed && 'absolute -right-1 -top-1')}>{counters[href]}</span>
            )}
          </Link>
        )
      })}

      {!isPautasOnly ? (
        <>
          {!collapsed && <p className="eyebrow px-3 pb-1 pt-5">Marca</p>}
          <div className={cn('min-h-[72px] flex-1 space-y-0.5 overflow-y-auto', collapsed && 'mt-4')}>
            {!collapsed && (
              <Link href={brandHref(searchParams, null)} className={cn(ITEM, 'px-3', pathname === '/calendar' && !currentBrand ? ACTIVE : IDLE)}>
                <span className="size-2 rounded-full border border-muted" aria-hidden />
                Todas
              </Link>
            )}
            {brands.map((b) => (
              <Link
                key={b.id}
                href={brandHref(searchParams, b.id)}
                title={b.name}
                className={cn(ITEM, currentBrand === b.id ? ACTIVE : IDLE, collapsed ? 'w-10 justify-center' : 'px-3')}
              >
                <BrandDot color={b.color} />
                {!collapsed && <span className="truncate">{b.name}</span>}
              </Link>
            ))}
          </div>
        </>
      ) : (
        <div className="flex-1" />
      )}

      <div className={cn('space-y-1 border-t border-line pt-2', collapsed && 'flex flex-col items-center')}>
        {!isPautasOnly && <MetaQuotaMeter quota={metaQuota} compact={collapsed} />}
        {!isPautasOnly && <StorageMeter bytes={storageBytes} compact={collapsed} />}
        {!collapsed && role !== 'admin' && (
          <p className="px-3 text-badge text-muted">Rol: {ROLE_LABEL[role]}</p>
        )}
        <ThemeToggle initial={theme} compact={collapsed} className={cn('h-[35px]', collapsed ? 'w-10 justify-center' : 'w-full px-3')} />
        <form action={signOut} className={cn('flex items-center gap-2', collapsed ? 'justify-center' : 'px-3')}>
          {!collapsed && (
            <Link href="/cuenta/contrasena" className="min-w-0 flex-1 truncate text-meta text-muted hover:text-fg" title={`${email} · cambiar contraseña`}>
              {email}
            </Link>
          )}
          <button type="submit" title="Salir" aria-label="Salir" className="grid size-7 place-items-center rounded-ctrl text-fg-2 hover:bg-line/40 hover:text-fg">
            <LogOut className="size-4" aria-hidden />
          </button>
        </form>
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
          title={collapsed ? 'Expandir menú' : 'Contraer menú'}
          className={cn('grid size-7 place-items-center rounded-ctrl text-muted hover:bg-line/40 hover:text-fg', !collapsed && 'ml-auto')}
        >
          {collapsed ? <ChevronsRight className="size-4" aria-hidden /> : <ChevronsLeft className="size-4" aria-hidden />}
        </button>
      </div>
    </aside>
  )
}
