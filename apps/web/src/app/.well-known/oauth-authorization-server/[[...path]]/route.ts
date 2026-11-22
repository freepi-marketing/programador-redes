import { serverEnv } from '@/lib/env'
import { authorizationServerMetadataUrl } from '@/lib/mcp/http'

export const dynamic = 'force-dynamic'

export async function GET() {
  const res = await fetch(authorizationServerMetadataUrl(serverEnv().NEXT_PUBLIC_SUPABASE_URL), { cache: 'no-store' })
  if (!res.ok) return Response.json({ error: 'No se pudieron leer los metadatos de Supabase.' }, { status: 502 })
  return Response.json(await res.json(), {
    headers: { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' },
  })
}
