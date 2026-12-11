export type TeamRole = 'admin' | 'community' | 'pautas'

export const TEAM_ROLES: { id: TeamRole; label: string; description: string }[] = [
  { id: 'admin', label: 'Administrador', description: 'Acceso total: aprobar, publicar, pautas, conexiones, reglas y equipo.' },
  { id: 'community', label: 'Community', description: 'Borradores, enviar a aprobación, calendario, estadísticas y bandeja.' },
  { id: 'pautas', label: 'Pautas', description: 'Solo sección de Pautas y reportes trimestrales (PDF / CSV).' },
]

export const ROLE_LABEL: Record<TeamRole, string> = {
  admin: 'Administrador',
  community: 'Community',
  pautas: 'Pautas',
}

export function parseTeamRole(value: unknown): TeamRole | null {
  return value === 'admin' || value === 'community' || value === 'pautas' ? value : null
}

export function defaultHome(role: TeamRole): string {
  return role === 'pautas' ? '/pautas' : '/hoy'
}

/** Rutas visibles y permitidas por rol (globales por ahora; listas para extenderse por marca). */
export function canAccessRoute(role: TeamRole, pathname: string): boolean {
  if (role === 'admin') return true
  if (pathname === '/cuenta/contrasena' || pathname.startsWith('/auth')) return true
  if (role === 'pautas') {
    return pathname === '/pautas' || pathname.startsWith('/pautas/')
  }
  // community
  if (pathname === '/pautas' || pathname.startsWith('/pautas/')) return false
  if (pathname === '/conexiones' || pathname.startsWith('/conexiones/')) return false
  if (pathname === '/equipo' || pathname.startsWith('/equipo/')) return false
  if (pathname === '/brands/new') return false
  if (/^\/brands\/[^/]+\/(connect|respuestas)(\/|$)/.test(pathname)) return false
  return true
}
