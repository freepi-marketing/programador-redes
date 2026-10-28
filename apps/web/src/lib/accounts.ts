export function connectedVia(network: string, meta: unknown): string | null {
  if (network !== 'instagram') return null
  const login = meta && typeof meta === 'object' ? (meta as Record<string, unknown>).login : undefined
  return login === 'instagram' ? 'vía Instagram' : 'vía Facebook'
}
