import { readSecret, type Db } from '@programador/db'
import { adMonitor, isMetaRateLimit, type AdLink, type GraphClient } from '@programador/publishers'
import { loadAdAccountGroups, withAdAccountToken } from './ad-account-groups'
import type { CommentReaders, CommentsAccount } from './sync-comments'

const SCAN_EVERY_MS = 55 * 60_000
const SPEND_EVERY_MS = 6 * 3_600_000
const LINK_STALE_MS = 24 * 3_600_000
const OWNERS_PER_RUN = 3
const OWNER_RETRY_MS = 24 * 3_600_000
const QUOTA_PAUSE_MS = 60 * 60_000
const ACCOUNTS_PER_RUN = 10

interface Link extends AdLink {
  recentSpend: boolean
}

interface StoredLink {
  ad_id: string
  ad_name: string
  effective_status: string | null
  created_time: string | null
  story_id: string | null
  instagram_media_id: string | null
  instagram_user_id: string | null
  has_recent_spend: boolean
  checked_at: string
  owner_checked_at: string | null
}

const fromStored = (s: StoredLink): Link => ({
  adId: s.ad_id, name: s.ad_name, effectiveStatus: s.effective_status, createdTime: s.created_time,
  storyId: s.story_id, instagramMediaId: s.instagram_media_id, instagramUserId: s.instagram_user_id, recentSpend: s.has_recent_spend,
})

/** La misma fila que usa sync-comments: una cuenta en dos marcas guarda todo en la más vieja. */
function canonicalAccounts(rows: CommentsAccount[]): Map<string, CommentsAccount> {
  const out = new Map<string, CommentsAccount>()
  const ordered = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
  for (const row of ordered) {
    const key = `${row.network}:${row.external_id}`
    if (!out.has(key)) out.set(key, row)
  }
  return out
}

interface Deps {
  db: Db
  graph: GraphClient
  readers: CommentReaders
}

/** Registra las publicaciones de los anuncios para que sync-comments las lea. Solo GET en Meta. */
export async function syncAdPosts({ db, graph, readers }: Deps, now = new Date()): Promise<void> {
  const groups = await loadAdAccountGroups(db, now)
  if (!groups.length) return
  const { data: scanRows, error: scanError } = await db.from('ad_post_scans').select('ad_account_external_id, scanned_at, spend_checked_at')
  if (scanError) throw scanError
  const scans = new Map((scanRows ?? []).map((s) => [s.ad_account_external_id, s]))
  const lastScan = (externalId: string) => {
    const at = scans.get(externalId)?.scanned_at
    return at ? Date.parse(at) : 0
  }
  const due = groups.filter((g) => now.getTime() - lastScan(g.externalId) >= SCAN_EVERY_MS).sort((a, b) => lastScan(a.externalId) - lastScan(b.externalId)).slice(0, ACCOUNTS_PER_RUN)
  if (!due.length) return

  const { data: socialRows, error: socialError } = await db
    .from('social_accounts')
    .select('id, brand_id, network, external_id, display_name, meta, access_token_secret_id, comments_synced_at, created_at, quota_high_until')
    .eq('status', 'active')
    .in('network', ['instagram', 'facebook'])
  if (socialError) throw socialError
  const accounts = canonicalAccounts((socialRows ?? []) as CommentsAccount[])
  let ownersLeft = OWNERS_PER_RUN
  const paused = new Set<string>()
  const pauseAccount = async (account: CommentsAccount) => {
    paused.add(account.id)
    const { error } = await db.from('social_accounts').update({ quota_high_until: new Date(now.getTime() + QUOTA_PAUSE_MS).toISOString() }).eq('network', account.network as 'instagram').eq('external_id', account.external_id)
    if (error) console.error('[sync-ad-posts]', error.message)
  }
  const inPause = (account: CommentsAccount) => paused.has(account.id) || (account.quota_high_until !== null && Date.parse(account.quota_high_until) > now.getTime())

  /** Instagram sin instagram_user_id: se prueba con las cuentas conectadas y solo vale si Meta dice que es suya. */
  async function ownerByTrying(mediaId: string): Promise<CommentsAccount | null> {
    for (const account of accounts.values()) {
      if (account.network !== 'instagram' || !account.access_token_secret_id || inPause(account)) continue
      try {
        const token = await readSecret(db, account.access_token_secret_id)
        if (!token) continue
        const reader = readers(account, token)
        const owner = await reader.ownerOf(mediaId)
        if (reader.overQuota()) await pauseAccount(account)
        if (owner === account.external_id) return account
      } catch (err) {
        if (isMetaRateLimit(err)) await pauseAccount(account)
      }
    }
    return null
  }

  for (const group of due) {
    const scan = scans.get(group.externalId)
    const stamp = now.toISOString()
    const counts = { ok: 0, noId: 0, noAccount: 0 }
    const checkSpend = !scan?.spend_checked_at || now.getTime() - Date.parse(scan.spend_checked_at) >= SPEND_EVERY_MS
    const result = await withAdAccountToken(db, group, async (token) => {
      const monitor = adMonitor(graph, token, group.externalId)
      const { data: stored, error } = await db
        .from('ad_post_links')
        .select('ad_id, ad_name, effective_status, created_time, story_id, instagram_media_id, instagram_user_id, has_recent_spend, checked_at, owner_checked_at')
        .eq('ad_account_external_id', group.externalId)
      if (error) throw error
      const cache = new Map(((stored ?? []) as StoredLink[]).map((s) => [s.ad_id, s]))

      const active = await monitor.activeAds()
      const activeIds = new Set(active.map((a) => a.adId))
      const links = new Map<string, Link>(active.map((a) => [a.adId, { ...a, recentSpend: false }]))
      const withSpend = checkSpend && !monitor.overQuota()
        ? new Set(await monitor.adsWithRecentSpend())
        : new Set([...cache.values()].filter((s) => s.has_recent_spend).map((s) => s.ad_id))
      const spendRead = checkSpend && !monitor.overQuota()

      const lookup = [...withSpend].filter((id) => {
        if (activeIds.has(id)) return false
        const known = cache.get(id)
        return !known || now.getTime() - Date.parse(known.checked_at) >= LINK_STALE_MS
      })
      const looked = lookup.length ? await monitor.adsByIds(lookup) : { ads: [], failed: [], stopped: false }
      for (const ad of looked.ads) links.set(ad.adId, { ...ad, recentSpend: true })
      // Lo que Meta no deja leer no tumba la lista: queda en caché y no se repite hasta otro día.
      for (const id of looked.failed) {
        if (!cache.has(id)) links.set(id, { adId: id, name: '', effectiveStatus: null, createdTime: null, storyId: null, instagramMediaId: null, instagramUserId: null, recentSpend: true })
      }
      const scanNotes = [
        looked.failed.length ? `Meta no dejó leer ${looked.failed.length} ${looked.failed.length === 1 ? 'anuncio' : 'anuncios'}.` : null,
        looked.stopped ? 'Meta negó el permiso sobre el lote de anuncios pausados.' : null,
      ].filter(Boolean)
      for (const id of withSpend) {
        const known = cache.get(id)
        if (!links.has(id) && known) links.set(id, { ...fromStored(known), recentSpend: true })
      }
      for (const link of links.values()) {
        link.recentSpend = withSpend.has(link.adId)
        const known = cache.get(link.adId)
        if (!link.instagramUserId && known?.instagram_user_id && known.instagram_media_id === link.instagramMediaId) link.instagramUserId = known.instagram_user_id
      }

      // De a pocos y lo menos revisado primero: ningún anuncio se queda sin turno entre corridas.
      const ownerChecked = (id: string) => {
        const at = cache.get(id)?.owner_checked_at
        return at ? Date.parse(at) : 0
      }
      const ownerTried = new Set<string>()
      const unknownOwner = [...links.values()]
        .filter((l) => l.instagramMediaId && !l.instagramUserId && now.getTime() - ownerChecked(l.adId) >= OWNER_RETRY_MS)
        .sort((a, b) => ownerChecked(a.adId) - ownerChecked(b.adId))
      for (const link of unknownOwner) {
        if (ownersLeft <= 0) break
        ownersLeft--
        ownerTried.add(link.adId)
        const owner = await ownerByTrying(link.instagramMediaId!)
        // Guardado en el caché: no se vuelve a buscar.
        if (owner) link.instagramUserId = owner.external_id
      }

      // Una publicación puede estar en varios anuncios: se nombra con el activo.
      const posts = new Map<string, { account: CommentsAccount; externalId: string; name: string; active: boolean; created: string | null }>()
      const add = (account: CommentsAccount, externalId: string, link: Link) => {
        const key = `${account.id}|${externalId}`
        const isActive = link.effectiveStatus === 'ACTIVE'
        const seen = posts.get(key)
        if (!seen || (isActive && !seen.active)) posts.set(key, { account, externalId, name: link.name, active: isActive, created: link.createdTime })
      }
      const rows = []
      for (const link of links.values()) {
        let mapped = false
        if (link.storyId) {
          const page = link.storyId.split('_')[0]!
          const account = accounts.get(`facebook:${page}`)
          if (account) { add(account, link.storyId, link); mapped = true }
        }
        if (link.instagramMediaId) {
          const account = link.instagramUserId ? accounts.get(`instagram:${link.instagramUserId}`) : undefined
          if (account) { add(account, link.instagramMediaId, link); mapped = true }
        }
        const mapping = mapped ? 'ok' : link.storyId || link.instagramMediaId ? 'no_account' : 'no_id'
        if (mapping === 'ok') counts.ok++
        else if (mapping === 'no_id') counts.noId++
        else counts.noAccount++
        const previous = cache.get(link.adId)
        rows.push({
          ad_account_external_id: group.externalId,
          ad_id: link.adId,
          ad_name: link.name,
          effective_status: link.effectiveStatus,
          created_time: link.createdTime,
          story_id: link.storyId,
          instagram_media_id: link.instagramMediaId,
          instagram_user_id: link.instagramUserId,
          mapping,
          has_recent_spend: link.recentSpend,
          owner_checked_at: ownerTried.has(link.adId) ? stamp : previous?.owner_checked_at ?? null,
          checked_at: activeIds.has(link.adId) || lookup.includes(link.adId) || !previous ? stamp : previous.checked_at,
        })
      }
      if (rows.length) {
        const { error: saveError } = await db.from('ad_post_links').upsert(rows, { onConflict: 'ad_account_external_id,ad_id' })
        if (saveError) throw saveError
      }
      // Lo que ya no está activo ni gastó en 30 días deja el caché.
      const gone = [...cache.keys()].filter((id) => !links.has(id))
      if (gone.length) {
        const { error: deleteError } = await db.from('ad_post_links').delete().eq('ad_account_external_id', group.externalId).in('ad_id', gone)
        if (deleteError) throw deleteError
      }

      for (const post of posts.values()) {
        // Solo la marca: un orgánico conserva sus datos y sus conteos.
        const marker = { is_ad: true, ad_name: post.name.slice(0, 200) || 'Anuncio', ad_seen_at: stamp }
        const { data: updated, error: markError } = await db.from('comment_posts').update(marker).eq('social_account_id', post.account.id).eq('external_post_id', post.externalId).select('external_post_id')
        if (markError) throw markError
        if (updated?.length) continue
        const { error: insertError } = await db.from('comment_posts').upsert(
          // La fecha real llega cuando sync-comments lea la publicación.
          { social_account_id: post.account.id, brand_id: post.account.brand_id, external_post_id: post.externalId, published_at: post.created ?? stamp, ...marker },
          { onConflict: 'social_account_id,external_post_id' },
        )
        if (insertError) throw insertError
      }

      const { error: saveScan } = await db.from('ad_post_scans').upsert({
        ad_account_external_id: group.externalId,
        scanned_at: stamp,
        spend_checked_at: spendRead ? stamp : scan?.spend_checked_at ?? null,
        ads_ok: counts.ok,
        ads_no_id: counts.noId,
        ads_no_account: counts.noAccount,
        error: scanNotes.length ? scanNotes.join(' ') : null,
      })
      if (saveScan) throw saveScan
      return { overQuota: monitor.overQuota() }
    }, now, 'sync-ad-posts')
    if (!result.ok && result.error) {
      // Se estampa también el fallo: no se insiste hasta la siguiente hora.
      const { error } = await db.from('ad_post_scans').upsert({ ad_account_external_id: group.externalId, scanned_at: stamp, error: result.error })
      if (error) console.error('[sync-ad-posts]', error.message)
    }
  }
}
