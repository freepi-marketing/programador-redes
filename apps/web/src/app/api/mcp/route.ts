import { serverEnv } from '@/lib/env'
import { handleMcp } from '@/lib/mcp/handler'

export const dynamic = 'force-dynamic'

function env() {
  const e = serverEnv()
  return { siteUrl: e.SITE_URL, supabaseUrl: e.NEXT_PUBLIC_SUPABASE_URL, anonKey: e.NEXT_PUBLIC_SUPABASE_ANON_KEY }
}

export async function POST(req: Request) {
  return handleMcp(req, env())
}

export async function GET(req: Request) {
  return handleMcp(req, env())
}

export async function DELETE(req: Request) {
  return handleMcp(req, env())
}
