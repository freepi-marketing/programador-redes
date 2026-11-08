import { NextResponse, type NextRequest } from 'next/server'
import { upsertSocialAccount } from '@programador/db'
import { exchangeLinkedInCode, fetchLinkedInProfile } from '@programador/publishers'
import { serverEnv } from '@/lib/env'
import { linkedInEnabled, linkedInRedirectUri } from '@/lib/linkedin'
import { verifyState, type OAuthState } from '@/lib/oauth-state'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

export async function GET(request: NextRequest) {
  const env = serverEnv()
  if (!linkedInEnabled()) return new NextResponse('Falta configurar la app de LinkedIn.', { status: 503 })
  const params = request.nextUrl.searchParams
  const code = params.get('code')
  const rawState = params.get('state')
  if (!code || !rawState) return NextResponse.redirect(new URL('/brands', env.SITE_URL)) // la persona canceló

  let state: OAuthState
  try {
    state = verifyState(rawState, env.OAUTH_STATE_SECRET)
  } catch {
    return new NextResponse('El enlace de conexión no es válido o venció. Vuelve a intentarlo.', { status: 400 })
  }
  if (request.cookies.get('li_oauth_nonce')?.value !== state.nonce) {
    return new NextResponse('La conexión no se inició desde este navegador.', { status: 400 })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== state.userId) return new NextResponse('Sesión distinta a la que inició la conexión.', { status: 403 })
  // RLS: la marca debe seguir visible para este usuario.
  const { data: brand } = await supabase.from('brands').select('id').eq('id', state.brandId).maybeSingle()
  if (!brand) return new NextResponse('Marca no encontrada', { status: 404 })

  try {
    const token = await exchangeLinkedInCode({ clientId: env.LINKEDIN_CLIENT_ID!, clientSecret: env.LINKEDIN_CLIENT_SECRET!, redirectUri: linkedInRedirectUri(), code })
    const profile = await fetchLinkedInProfile(token.accessToken)
    const service = createService()
    const accountId = await upsertSocialAccount(service, {
      brandId: state.brandId,
      network: 'linkedin',
      externalId: profile.id,
      displayName: profile.name,
      avatarUrl: profile.pictureUrl,
      accessToken: token.accessToken,
      tokenExpiresAt: token.expiresAt,
      scopes: token.scopes,
    })
    const { error: resumeError } = await service.rpc('resume_account_targets', { p_account_id: accountId })
    if (resumeError) console.error(`[oauth/linkedin] no se pudieron reanudar los destinos de ${accountId}: ${resumeError.message}`)

    const response = NextResponse.redirect(new URL(`/brands/${state.brandId}?connected=1`, env.SITE_URL))
    response.cookies.delete({ name: 'li_oauth_nonce', path: '/api/oauth/linkedin' })
    return response
  } catch (err) {
    console.error('linkedin oauth callback', err instanceof Error ? err.message : err)
    return NextResponse.redirect(new URL(`/brands/${state.brandId}?error=linkedin`, env.SITE_URL))
  }
}
