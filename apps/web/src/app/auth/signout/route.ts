import { NextResponse, type NextRequest } from 'next/server'
import { serverEnv } from '@/lib/env'
import { createClient } from '@/lib/supabase/server'

/** Un layout no puede escribir cookies; este handler cierra la sesión de quien no pertenece al equipo. */
export async function GET(request: NextRequest) {
  const supabase = await createClient()
  await supabase.auth.signOut()
  return NextResponse.redirect(new URL('/login?error=no-autorizado', serverEnv().SITE_URL))
}
