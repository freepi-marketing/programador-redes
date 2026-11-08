import { readSecret, type Db } from '@programador/db'
import { createZernioClient, fetchLinkedInProfile, sanitize, type GraphClient, type ZernioClient } from '@programador/publishers'
import type { Storage } from '@programador/storage'
import { isInstagramLogin } from '../publish/route-instagram'

const MAX_BYTES = 2 * 1024 * 1024

/** Donde vive la foto de una cuenta en R2; el panel la firma desde aquí. */
export const avatarPath = (accountId: string) => `avatars/${accountId}.jpg`

interface AccountRow { id: string; network: string; external_id: string; status: string; meta: unknown; access_token_secret_id: string | null }

interface Deps {
  db: Db
  storage: Storage
  graph: GraphClient
  instagramGraph: GraphClient
  zernio?: (apiKey: string) => Pick<ZernioClient, 'listAccounts'>
  fetchImpl?: typeof fetch
  log?: Pick<Console, 'error' | 'log'>
}

/**
 * Las fotos de perfil de Meta y TikTok son enlaces firmados que caducan en días: se pide uno fresco a la red,
 * se descarga y se guarda en R2. Si algo falla, esa cuenta conserva la foto anterior.
 */
export async function refreshAvatars({ db, storage, graph, instagramGraph, zernio = createZernioClient, fetchImpl = fetch, log = console }: Deps): Promise<void> {
  const { data, error } = await db.from('social_accounts').select('id, network, external_id, status, meta, access_token_secret_id').eq('status', 'active')
  if (error) throw error
  const zernioAccounts = new Map<string, Promise<Map<string, string | undefined>>>()

  for (const a of (data ?? []) as AccountRow[]) {
    try {
      const token = a.access_token_secret_id ? await readSecret(db, a.access_token_secret_id) : null
      if (!token) continue
      let url: string | null | undefined = null
      if (a.network === 'facebook') {
        const page = await graph.get<{ picture?: { data?: { url?: string } } }>(a.external_id, { fields: 'picture.type(large){url}', access_token: token })
        url = page.picture?.data?.url
      } else if (a.network === 'instagram') {
        const client = isInstagramLogin((a.meta ?? {}) as Record<string, unknown>) ? instagramGraph : graph
        url = (await client.get<{ profile_picture_url?: string }>(a.external_id, { fields: 'profile_picture_url', access_token: token })).profile_picture_url
      } else if (a.network === 'tiktok') {
        // Una sola lista por llave de Zernio.
        if (!zernioAccounts.has(token)) {
          zernioAccounts.set(token, zernio(token).listAccounts('tiktok').then((list) => new Map(list.map((z) => [z._id, z.profilePicture]))))
        }
        url = (await zernioAccounts.get(token)!).get(a.external_id)
      } else if (a.network === 'linkedin') {
        url = (await fetchLinkedInProfile(token, fetchImpl)).pictureUrl
      }
      if (!url) continue
      const res = await fetchImpl(url)
      const type = res.headers.get('content-type') ?? ''
      if (!res.ok || !type.startsWith('image/')) throw new Error(`la imagen respondió ${res.status}`)
      const body = new Uint8Array(await res.arrayBuffer())
      if (body.length === 0 || body.length > MAX_BYTES) throw new Error('la imagen está vacía o pesa demasiado')
      await storage.put(avatarPath(a.id), body, type)
      const { error: updateError } = await db.from('social_accounts').update({ avatar_url: url }).eq('id', a.id)
      if (updateError) throw updateError
    } catch (err) {
      log.error(`[refresh-avatars] ${a.network} ${a.id}:`, sanitize(err instanceof Error ? err.message : String(err)))
    }
  }
}
