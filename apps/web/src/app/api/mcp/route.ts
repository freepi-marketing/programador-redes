import { serverEnv } from '@/lib/env'
import { handleMcp } from '@/lib/mcp/handler'
import { methodNotAllowed } from '@/lib/mcp/http'

export const dynamic = 'force-dynamic'

function env() {
  const e = serverEnv()
  return { siteUrl: e.SITE_URL, supabaseUrl: e.NEXT_PUBLIC_SUPABASE_URL, anonKey: e.NEXT_PUBLIC_SUPABASE_ANON_KEY }
}

export async function POST(req: Request) {
  return handleMcp(req, env())
}

// Modo sin sesión: GET abriría un flujo SSE que nunca termina y DELETE no tiene sesión que cerrar.
export function GET() {
  return methodNotAllowed()
}

export function DELETE() {
  return methodNotAllowed()
}
