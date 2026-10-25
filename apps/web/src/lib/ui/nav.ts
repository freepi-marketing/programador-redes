export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** Enlace al calendario filtrado por marca (null = todas), conservando vista y día. */
export function brandHref(current: URLSearchParams, brandId: string | null): string {
  const params = new URLSearchParams()
  for (const key of ['vista', 'dia']) {
    const value = current.get(key)
    if (value) params.set(key, value)
  }
  if (brandId) params.set('marca', brandId)
  const query = params.toString()
  return query ? `/calendar?${query}` : '/calendar'
}
