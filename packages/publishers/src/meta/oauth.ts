import type { GraphClient } from './graph'

export const META_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'business_management',
  'instagram_basic',
  'instagram_content_publish',
  'instagram_manage_insights',
  'read_insights',
  'ads_read',
  'instagram_manage_comments',
  'pages_manage_engagement',
  'pages_read_user_content',
  'instagram_manage_messages',
  'pages_messaging',
  // Suscribir páginas a webhooks en tiempo real (comentarios e historias de Instagram).
  'pages_manage_metadata',
  // Borrar publicaciones de Instagram (DELETE /<ig-media-id>, etapa 0d).
  'instagram_manage_contents',
] as const

export function buildMetaAuthorizeUrl(opts: { appId: string; redirectUri: string; state: string; version: string; configId?: string }): string {
  const url = new URL(`https://www.facebook.com/${opts.version}/dialog/oauth`)
  url.searchParams.set('client_id', opts.appId)
  url.searchParams.set('redirect_uri', opts.redirectUri)
  url.searchParams.set('state', opts.state)
  url.searchParams.set('response_type', 'code')
  // Facebook Login for Business define los permisos en una configuración de la app.
  if (opts.configId) url.searchParams.set('config_id', opts.configId)
  else url.searchParams.set('scope', META_SCOPES.join(','))
  return url.toString()
}

interface TokenResponse {
  access_token: string
  expires_in?: number
}

export interface MetaUserToken {
  accessToken: string
  expiresAt: Date | null
}

/** code → token corto → token de larga duración (~60 días). Los tokens de página derivados de él no vencen. */
export async function exchangeCodeForLongLivedToken(opts: {
  client: GraphClient
  appId: string
  appSecret: string
  redirectUri: string
  code: string
  now?: Date
}): Promise<MetaUserToken> {
  const short = await opts.client.get<TokenResponse>('oauth/access_token', {
    client_id: opts.appId,
    client_secret: opts.appSecret,
    redirect_uri: opts.redirectUri,
    code: opts.code,
  })
  const long = await opts.client.get<TokenResponse>('oauth/access_token', {
    grant_type: 'fb_exchange_token',
    client_id: opts.appId,
    client_secret: opts.appSecret,
    fb_exchange_token: short.access_token,
  })
  const now = opts.now ?? new Date()
  return {
    accessToken: long.access_token,
    expiresAt: long.expires_in ? new Date(now.getTime() + long.expires_in * 1000) : null,
  }
}
