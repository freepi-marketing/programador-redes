import { serverEnv } from '@/lib/env'
import { authorizationServerMetadataUrl } from '@/lib/mcp/http'

export const dynamic = 'force-dynamic'

const FAILED = () => Response.json({ error: 'No se pudieron leer los metadatos de Supabase.' }, { status: 502 })

export async function GET() {
  let metadata: unknown
  try {
    const res = await fetch(authorizationServerMetadataUrl(serverEnv().NEXT_PUBLIC_SUPABASE_URL), {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) return FAILED()
    metadata = await res.json()
  } catch {
    return FAILED()
  }
  return Response.json(metadata, {
    headers: { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' },
  })
}
