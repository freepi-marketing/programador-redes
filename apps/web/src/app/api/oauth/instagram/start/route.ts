import { NextResponse, type NextRequest } from 'next/server'
import { buildInstagramAuthorizeUrl } from '@programador/publishers'
import { serverEnv } from '@/lib/env'
import { instagramLoginEnabled, instagramRedirectUri } from '@/lib/instagram'
import { signState } from '@/lib/oauth-state'
import { createClient } from '@/lib/supabase/server'

export async function GET(request: NextRequest) {
  const env = serverEnv()
  if (!instagramLoginEnabled()) return new NextResponse('Falta configurar la app de Instagram.', { status: 503 })
  const brandId = request.nextUrl.searchParams.get('brandId')
  if (!brandId) return new NextResponse('Falta brandId', { status: 400 })

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(new URL('/login', serverEnv().SITE_URL))
  const { data: brand } = await supabase.from('brands').select('id').eq('id', brandId).maybeSingle()
  if (!brand) return new NextResponse('Marca no encontrada', { status: 404 })

  const { state, nonce } = signState({ brandId, userId: user.id }, env.OAUTH_STATE_SECRET)
  const response = NextResponse.redirect(buildInstagramAuthorizeUrl({ appId: env.INSTAGRAM_APP_ID!, redirectUri: instagramRedirectUri(), state }))
  response.cookies.set('ig_oauth_nonce', nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 600,
    path: '/api/oauth/instagram',
  })
  return response
}
