import { readSecret, type Db } from '@programador/db'
import { isMetaRateLimit, readInstagramStories, type GraphClient, type StoryStat } from '@programador/publishers'
import { isInstagramLogin } from '../publish/route-instagram'

export interface SyncStoriesDeps {
  db: Db
  graph: GraphClient
  instagramGraph: GraphClient
  readStories?: (graph: GraphClient, igId: string, token: string) => Promise<StoryStat[]>
  now?: () => Date
  log?: Pick<Console, 'log' | 'error'>
}

const KEEP_FIELDS = ['media_type', 'thumbnail_url', 'published_at', 'views', 'reach', 'replies', 'taps_forward', 'taps_back', 'exits'] as const

/**
 * Sincroniza historias activas (< 24 h) de cuentas de Instagram para guardar miniatura, fecha y métricas
 * antes de que desaparezcan. Nunca sobrescribe un cierre final que ya llegó por webhook `story_insights`.
 */
export async function syncStories({
  db,
  graph,
  instagramGraph,
  readStories = readInstagramStories,
  now = () => new Date(),
  log = console,
}: SyncStoriesDeps): Promise<{ synced: number }> {
  const { data: accounts, error } = await db
    .from('social_accounts')
    .select('id, brand_id, external_id, meta, access_token_secret_id')
    .eq('network', 'instagram')
    .eq('status', 'active')
    .not('access_token_secret_id', 'is', null)
  if (error) throw error
  if (!accounts?.length) return { synced: 0 }

  let synced = 0
  const syncedAt = now().toISOString()

  for (const acc of accounts) {
    if (!acc.access_token_secret_id) continue
    const token = await readSecret(db, acc.access_token_secret_id)
    if (!token) continue
    const client = isInstagramLogin((acc.meta ?? {}) as Record<string, unknown>) ? instagramGraph : graph
    try {
      const stories = await readStories(client, acc.external_id, token)
      if (!stories.length) continue

      const { data: existing } = await db
        .from('ig_story_insights')
        .select('external_story_id, source, media_type, thumbnail_url, published_at, views, reach, replies, taps_forward, taps_back, exits')
        .eq('social_account_id', acc.id)
        .in('external_story_id', stories.map((s) => s.externalId))
      const prevById = new Map(((existing ?? []) as unknown as Record<string, unknown>[]).map((r) => [r.external_story_id as string, r]))

      const rows = stories.flatMap((s) => {
        const prev = prevById.get(s.externalId)
        if (prev?.source === 'webhook') return []
        const row: Record<string, unknown> = {
          social_account_id: acc.id,
          brand_id: acc.brand_id,
          external_story_id: s.externalId,
          media_type: s.mediaType,
          thumbnail_url: s.thumbnailUrl,
          published_at: s.publishedAt,
          views: s.views,
          reach: s.reach,
          replies: s.replies,
          taps_forward: s.tapsForward,
          taps_back: s.tapsBack,
          exits: s.exits,
          source: 'poll',
          synced_at: syncedAt,
        }
        if (prev) {
          for (const key of KEEP_FIELDS) row[key] ??= prev[key] ?? null
        }
        return [row]
      })

      if (rows.length) {
        const { error: upsertErr } = await db
          .from('ig_story_insights')
          .upsert(rows as never, { onConflict: 'social_account_id,external_story_id' })
        if (upsertErr) throw upsertErr
        synced += rows.length
      }
    } catch (err) {
      if (isMetaRateLimit(err)) {
        log.log('[sync-stories] límite de Meta alcanzado; se reintentará en la siguiente vuelta')
        break
      }
      log.error(`[sync-stories] cuenta ${acc.id}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return { synced }
}
