import { NextResponse, type NextRequest } from 'next/server'
import { serverEnv } from '@/lib/env'
import { createClient } from '@/lib/supabase/server'

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code')
  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) return NextResponse.redirect(new URL('/brands', serverEnv().SITE_URL))
  }
  return NextResponse.redirect(new URL('/login?error=link', serverEnv().SITE_URL))
}
