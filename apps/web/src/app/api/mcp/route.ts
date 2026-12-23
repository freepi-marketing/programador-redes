import { replyToComment } from '@programador/comments'
import { createBrandEmailCampaign, loadBrevoOptions } from '@/lib/brevo/service'
import { sendReply } from '@/lib/comments/send'
import { serverEnv } from '@/lib/env'
import { completeDirectUpload, startDirectUpload } from '@/lib/media/direct-upload'
import { importMediaFromUrl } from '@/lib/media/import-url'
import { sendDirectMessage } from '@/lib/messages/service'
import { handleMcp, type McpDeps } from '@/lib/mcp/handler'
import { methodNotAllowed } from '@/lib/mcp/http'
import { mediaStorage } from '@/lib/storage'
import { createService } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'
// La importación por enlace puede tardar: Next no debe cortar la respuesta antes.
export const maxDuration = 300

function env() {
  const e = serverEnv()
  return { siteUrl: e.SITE_URL, supabaseUrl: e.NEXT_PUBLIC_SUPABASE_URL, anonKey: e.NEXT_PUBLIC_SUPABASE_ANON_KEY }
}

const deps: McpDeps = {
  importMedia: (input) => importMediaFromUrl({ storage: mediaStorage(), service: createService() }, input),
  startDirectUpload: (input) => startDirectUpload({ storage: mediaStorage(), service: createService() }, input),
  completeDirectUpload: (asset) => completeDirectUpload({ storage: mediaStorage(), service: createService() }, asset),
  replyToComment: (input) => replyToComment({ service: createService(), send: sendReply }, input),
  sendDm: (input) => sendDirectMessage({ service: createService(), ...input }),
  loadEmailOptions: (brandId) => loadBrevoOptions(createService(), brandId),
  createEmailCampaign: (input) => createBrandEmailCampaign(createService(), input),
}

export async function POST(req: Request) {
  return handleMcp(req, env(), deps)
}

// Modo sin sesión: GET abriría un flujo SSE que nunca termina y DELETE no tiene sesión que cerrar.
export function GET() {
  return methodNotAllowed()
}

export function DELETE() {
  return methodNotAllowed()
}
