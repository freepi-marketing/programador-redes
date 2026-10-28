import { NextResponse, type NextRequest } from 'next/server'
import { upsertSocialAccount } from '@programador/db'
import { exchangeInstagramCode, fetchInstagramProfile, INSTAGRAM_SCOPES } from '@programador/publishers'
import { serverEnv } from '@/lib/env'
import { instagramClient, instagramLoginEnabled, instagramRedirectUri } from '@/lib/instagram'
import { verifyState, type OAuthState } from '@/lib/oauth-state'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

export async function GET(request: NextRequest) {
  const env = serverEnv()
  if (!instagramLoginEnabled()) return new NextResponse('Falta configurar la app de Instagram.', { status: 503 })
  // Si Instagram regresó por el túnel https, se rebota a la dirección del panel: ahí están la sesión y el nonce.
  const site = new URL(env.SITE_URL)
  const arrivedHost = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  if (arrivedHost && arrivedHost !== site.host) {
    return NextResponse.redirect(new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, site))
  }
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
  if (request.cookies.get('ig_oauth_nonce')?.value !== state.nonce) {
    return new NextResponse('La conexión no se inició desde este navegador.', { status: 400 })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== state.userId) return new NextResponse('Sesión distinta a la que inició la conexión.', { status: 403 })
  // RLS: la marca debe seguir visible para este usuario.
  const { data: brand } = await supabase.from('brands').select('id').eq('id', state.brandId).maybeSingle()
  if (!brand) return new NextResponse('Marca no encontrada', { status: 404 })

  try {
    // Instagram a veces agrega "#_" al código; se quita.
    const token = await exchangeInstagramCode({
      appId: env.INSTAGRAM_APP_ID!, appSecret: env.INSTAGRAM_APP_SECRET!, redirectUri: instagramRedirectUri(), code: code.replace(/#_$/, ''),
    })
    const profile = await fetchInstagramProfile(instagramClient(), token.accessToken)
    const service = createService()
    const accountId = await upsertSocialAccount(service, {
      brandId: state.brandId,
      network: 'instagram',
      externalId: profile.userId,
      displayName: `@${profile.username}`,
      avatarUrl: profile.pictureUrl,
      accessToken: token.accessToken,
      tokenExpiresAt: token.expiresAt,
      scopes: [...INSTAGRAM_SCOPES],
      meta: { login: 'instagram' },
    })
    const { error: resumeError } = await service.rpc('resume_account_targets', { p_account_id: accountId })
    if (resumeError) console.error(`[oauth/instagram] no se pudieron reanudar los destinos de ${accountId}: ${resumeError.message}`)

    const response = NextResponse.redirect(new URL(`/brands/${state.brandId}?connected=1`, env.SITE_URL))
    response.cookies.delete({ name: 'ig_oauth_nonce', path: '/api/oauth/instagram' })
    return response
  } catch (err) {
    console.error('instagram oauth callback', err)
    return NextResponse.redirect(new URL(`/brands/${state.brandId}?error=instagram`, env.SITE_URL))
  }
}
