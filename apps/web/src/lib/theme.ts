export type Theme = 'dark' | 'light'

export const THEME_COOKIE = 'theme'
export const SIDEBAR_COOKIE = 'sidebar'

/** El panel es oscuro salvo que la persona haya elegido claro. */
export function parseTheme(value: string | undefined): Theme {
  return value === 'light' ? 'light' : 'dark'
}

export function parseSidebarCollapsed(value: string | undefined): boolean {
  return value === 'collapsed'
}
