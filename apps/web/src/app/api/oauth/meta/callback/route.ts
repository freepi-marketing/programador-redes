import { NextResponse, type NextRequest } from 'next/server'
import { deleteSecret, storeSecret } from '@programador/db'
import { exchangeCodeForLongLivedToken } from '@programador/publishers'
import { serverEnv } from '@/lib/env'
import { metaClient, metaRedirectUri } from '@/lib/meta'
import { verifyState, type OAuthState } from '@/lib/oauth-state'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

export async function GET(request: NextRequest) {
  const env = serverEnv()
  const params = request.nextUrl.searchParams
  const code = params.get('code')
  const rawState = params.get('state')
  if (!code || !rawState) return NextResponse.redirect(new URL('/brands', env.SITE_URL)) // el usuario canceló

  let state: OAuthState
  try {
    state = verifyState(rawState, env.OAUTH_STATE_SECRET)
  } catch {
    return new NextResponse('El enlace de conexión no es válido o venció. Vuelve a intentarlo.', { status: 400 })
  }
  if (request.cookies.get('meta_oauth_nonce')?.value !== state.nonce) {
    return new NextResponse('La conexión no se inició desde este navegador.', { status: 400 })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== state.userId) return new NextResponse('Sesión distinta a la que inició la conexión.', { status: 403 })

  try {
    const token = await exchangeCodeForLongLivedToken({
      client: metaClient(),
      appId: env.META_APP_ID,
      appSecret: env.META_APP_SECRET,
      redirectUri: metaRedirectUri(),
      code,
    })
    const service = createService()
    const secretId = await storeSecret(service, token.accessToken)
    const { data: session, error } = await service
      .from('oauth_sessions')
      .insert({ brand_id: state.brandId, network: 'facebook', user_token_secret_id: secretId, user_token_expires_at: token.expiresAt?.toISOString() ?? null, created_by: user.id })
      .select('id')
      .single()
    if (error) {
      await deleteSecret(service, secretId)
      throw error
    }

    const response = NextResponse.redirect(new URL(`/brands/${state.brandId}/connect/meta?session=${session.id}`, env.SITE_URL))
    response.cookies.delete({ name: 'meta_oauth_nonce', path: '/api/oauth/meta' })
    return response
  } catch (err) {
    console.error('meta oauth callback', err)
    return NextResponse.redirect(new URL(`/brands/${state.brandId}?error=meta`, env.SITE_URL))
  }
}
