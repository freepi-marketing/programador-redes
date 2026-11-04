'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LogOut } from 'lucide-react'
import type { Theme } from '@/lib/theme'
import { cn } from '@/lib/ui/cn'
import { isNavActive } from '@/lib/ui/nav'
import { signOut } from './actions'
import { NAV } from './sidebar'
import { ThemeToggle } from './theme-toggle'

// En celular no caben siete pestañas más tema y salir: Equipo, Estadísticas y Bandeja se abren desde Marcas.
const MOBILE_NAV = NAV.filter((n) => n.href !== '/equipo' && n.href !== '/estadisticas' && n.href !== '/bandeja' && n.href !== '/pautas')

/** Barra inferior en celular (el sidebar se oculta bajo 768px). */
export function MobileTabBar({ pending, theme }: { pending: number; theme: Theme }) {
  const pathname = usePathname()
  return (
    <nav className="fixed inset-x-2 bottom-2 z-20 flex h-[60px] items-center justify-around rounded-float border border-line bg-glass shadow-pop backdrop-blur-md md:hidden">
      {MOBILE_NAV.map(({ href, label, icon: Icon }) => {
        const active = isNavActive(pathname, href)
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={cn('relative flex flex-col items-center gap-0.5 px-3 text-meta', active ? 'text-primary-text' : 'text-fg-2')}>
            <Icon className="size-5" aria-hidden />
            {label}
            {href === '/pendientes' && pending > 0 && (
              <span className="absolute -top-1 right-2 rounded-badge bg-primary-soft px-1 text-badge text-primary-text">{pending}</span>
            )}
          </Link>
        )
      })}
      <ThemeToggle initial={theme} compact className="size-10 justify-center" />
      <form action={signOut}>
        <button type="submit" title="Salir" aria-label="Salir" className="grid size-10 place-items-center rounded-ctrl text-fg-2 hover:bg-line/40 hover:text-fg">
          <LogOut className="size-5" aria-hidden />
        </button>
      </form>
    </nav>
  )
}
