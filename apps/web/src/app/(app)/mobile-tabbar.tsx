'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { Theme } from '@/lib/theme'
import { cn } from '@/lib/ui/cn'
import { isNavActive } from '@/lib/ui/nav'
import { NAV } from './sidebar'
import { ThemeToggle } from './theme-toggle'

/** Barra inferior en celular (el sidebar se oculta bajo 768px). */
export function MobileTabBar({ pending, theme }: { pending: number; theme: Theme }) {
  const pathname = usePathname()
  return (
    <nav className="fixed inset-x-2 bottom-2 z-20 flex h-[60px] items-center justify-around rounded-float border border-line bg-glass shadow-pop backdrop-blur-md md:hidden">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = isNavActive(pathname, href)
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={cn('relative flex flex-col items-center gap-0.5 px-3 text-meta', active ? 'text-nav-active-text' : 'text-fg-2')}>
            <Icon className="size-5" aria-hidden />
            {label}
            {href === '/pendientes' && pending > 0 && (
              <span className="absolute -top-1 right-2 rounded-badge bg-primary-soft px-1 text-badge text-primary-text">{pending}</span>
            )}
          </Link>
        )
      })}
      <ThemeToggle initial={theme} compact className="size-10 justify-center" />
    </nav>
  )
}
