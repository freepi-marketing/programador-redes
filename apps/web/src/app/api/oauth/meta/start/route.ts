import { NextResponse, type NextRequest } from 'next/server'
import { buildMetaAuthorizeUrl } from '@programador/publishers'
import { serverEnv } from '@/lib/env'
import { metaRedirectUri } from '@/lib/meta'
import { signState } from '@/lib/oauth-state'
import { createClient } from '@/lib/supabase/server'

export async function GET(request: NextRequest) {
  const env = serverEnv()
  const brandId = request.nextUrl.searchParams.get('brandId')
  if (!brandId) return new NextResponse('Falta brandId', { status: 400 })

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(new URL('/login', serverEnv().SITE_URL))
  const { data: brand } = await supabase.from('brands').select('id').eq('id', brandId).maybeSingle()
  if (!brand) return new NextResponse('Marca no encontrada', { status: 404 })

  const { state, nonce } = signState({ brandId, userId: user.id }, env.OAUTH_STATE_SECRET)
  const response = NextResponse.redirect(
    buildMetaAuthorizeUrl({ appId: env.META_APP_ID, redirectUri: metaRedirectUri(), state, version: env.META_GRAPH_VERSION, configId: env.META_LOGIN_CONFIG_ID }),
  )
  response.cookies.set('meta_oauth_nonce', nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 600,
    path: '/api/oauth/meta',
  })
  return response
}
