'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Ellipsis, LogOut, X } from 'lucide-react'
import { canAccessRoute, type TeamRole } from '@/lib/auth/roles'
import type { Theme } from '@/lib/theme'
import { cn } from '@/lib/ui/cn'
import { isNavActive } from '@/lib/ui/nav'
import { signOut } from './actions'
import { NAV } from './sidebar'
import { ThemeToggle } from './theme-toggle'

// En celular caben cuatro pestañas; el resto, el tema y salir van en "Más".
const MAIN = ['/hoy', '/calendar', '/pendientes', '/bandeja']

const Count = ({ n, className }: { n: number; className?: string }) =>
  n > 0 ? <span className={cn('rounded-badge bg-primary-soft px-1 text-badge text-primary-text', className)}>{n}</span> : null

/** Barra inferior en celular (el sidebar se oculta bajo 768px). */
export function MobileTabBar({ role, pending, newComments, theme }: { role: TeamRole; pending: number; newComments: number; theme: Theme }) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const counts: Record<string, number> = { '/pendientes': pending, '/bandeja': newComments }
  const allowed = NAV.filter((n) => canAccessRoute(role, n.href))
  const tabs = allowed.filter((n) => MAIN.includes(n.href))
  const finalTabs = tabs.length > 0 ? tabs : allowed.slice(0, 4)
  const tabHrefs = new Set<string>(finalTabs.map((t) => t.href))
  const more = allowed.filter((n) => !tabHrefs.has(n.href))
  const moreActive = more.some((n) => isNavActive(pathname, n.href))

  // Cambiar de página cierra el menú.
  useEffect(() => setOpen(false), [pathname])

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-20 bg-scrim md:hidden" onClick={() => setOpen(false)} aria-hidden />
      )}
      {open && (
        <div role="dialog" aria-label="Más secciones" className="fixed inset-x-2 bottom-[72px] z-30 space-y-1 rounded-float border border-line bg-surface p-2 shadow-pop motion-safe:animate-[sheet-in_160ms_ease-out] md:hidden">
          {more.map(({ href, label, icon: Icon }) => {
            const active = isNavActive(pathname, href)
            return (
              <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={cn('flex h-11 items-center gap-3 rounded-ctrl px-3 text-body', active ? 'bg-nav-active text-nav-active-text' : 'text-fg hover:bg-line/40')}>
                <Icon className="size-5" aria-hidden />
                <span className="flex-1">{label}</span>
                <Count n={counts[href] ?? 0} />
              </Link>
            )
          })}
          <div className="flex items-center justify-between border-t border-line px-1 pt-2">
            <ThemeToggle initial={theme} />
            <form action={signOut}>
              <button type="submit" className="inline-flex h-9 items-center gap-2 rounded-ctrl px-3 text-body text-fg-2 hover:bg-line/40 hover:text-fg">
                <LogOut className="size-4" aria-hidden />Salir
              </button>
            </form>
          </div>
        </div>
      )}
      <nav className="fixed inset-x-2 bottom-2 z-30 flex h-[60px] items-center justify-around rounded-float border border-line bg-glass shadow-pop backdrop-blur-md md:hidden">
        {finalTabs.map(({ href, label, icon: Icon }) => {
          const active = isNavActive(pathname, href)
          return (
            <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={cn('relative flex flex-col items-center gap-0.5 px-3 text-meta', active ? 'text-primary-text' : 'text-fg-2')}>
              <Icon className="size-5" aria-hidden />
              {label}
              <Count n={counts[href] ?? 0} className="absolute -top-1 right-1" />
            </Link>
          )
        })}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className={cn('flex flex-col items-center gap-0.5 px-3 text-meta', open || moreActive ? 'text-primary-text' : 'text-fg-2')}
        >
          {open ? <X className="size-5" aria-hidden /> : <Ellipsis className="size-5" aria-hidden />}
          Más
        </button>
      </nav>
    </>
  )
}
