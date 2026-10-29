export function connectedVia(network: string, meta: unknown): string | null {
  const m = meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : {}
  if (network === 'tiktok') return m.via === 'zernio' ? 'vía Zernio' : null
  if (network !== 'instagram') return null
  return m.login === 'instagram' ? 'vía Instagram' : 'vía Facebook'
}
