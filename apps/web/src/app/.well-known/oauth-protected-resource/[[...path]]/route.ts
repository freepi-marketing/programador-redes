import { serverEnv } from '@/lib/env'
import { protectedResourceMetadata } from '@/lib/mcp/http'

export const dynamic = 'force-dynamic'

export async function GET() {
  const e = serverEnv()
  return Response.json(protectedResourceMetadata({ siteUrl: e.SITE_URL, supabaseUrl: e.NEXT_PUBLIC_SUPABASE_URL }), {
    headers: { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' },
  })
}
