'use server'

import { cookies } from 'next/headers'
import { parseTheme, SIDEBAR_COOKIE, THEME_COOKIE } from '@/lib/theme'

const ONE_YEAR = 60 * 60 * 24 * 365

export async function setTheme(theme: string) {
  ;(await cookies()).set(THEME_COOKIE, parseTheme(theme), { path: '/', maxAge: ONE_YEAR, sameSite: 'lax' })
}

export async function setSidebarCollapsed(collapsed: boolean) {
  ;(await cookies()).set(SIDEBAR_COOKIE, collapsed ? 'collapsed' : 'open', { path: '/', maxAge: ONE_YEAR, sameSite: 'lax' })
}
