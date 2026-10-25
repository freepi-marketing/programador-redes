'use client'

import { useState, useTransition } from 'react'
import { Moon, Sun } from 'lucide-react'
import type { Theme } from '@/lib/theme'
import { cn } from '@/lib/ui/cn'
import { setTheme } from '../theme-actions'

/** Cambia el tema al instante en la página y lo guarda en la cookie. */
export function ThemeToggle({ initial, compact, className }: { initial: Theme; compact?: boolean; className?: string }) {
  const [theme, setLocal] = useState<Theme>(initial)
  const [, start] = useTransition()
  const next: Theme = theme === 'dark' ? 'light' : 'dark'
  const label = next === 'light' ? 'Tema claro' : 'Tema oscuro'

  function toggle() {
    // Hay dos botones (sidebar y barra móvil): se parte del tema real de la página, no del estado de este botón.
    const target: Theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'
    setLocal(target)
    document.documentElement.dataset.theme = target
    start(() => setTheme(target))
  }

  return (
    <button type="button" onClick={toggle} title={label} aria-label={label} className={cn('flex items-center gap-2 rounded-ctrl text-body text-fg-2 hover:bg-line/40 hover:text-fg', className)}>
      {next === 'light' ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
      {!compact && label}
    </button>
  )
}
