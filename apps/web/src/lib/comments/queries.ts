import 'server-only'
import { createClient } from '@/lib/supabase/server'
import type { Network } from '@programador/publishers/rules'
import { accountKey, type StatsNetwork } from '@/lib/stats/summary'
import { buildThreads, type CommentStatus, type InboxComment, type OriginFilter, type StatusFilter } from './threads'

const MATCHING_LIMIT = 100
const THREAD_ROWS_LIMIT = 1000
const NETWORKS = ['instagram', 'facebook', 'tiktok'] as const

export async function countNewComments(): Promise<number> {
  const supabase = await createClient()
  const { data } = await supabase.rpc('count_new_comments')
  return Number(data ?? 0)
}

export interface InboxAccount {
  id: string
  brand_id: string
  network: Network
  external_id: string
  display_name: string
  comments_error: string | null
  comments_synced_at: string | null
}

export interface InboxPost {
  caption: string
  permalink: string | null
  thumbnailUrl: string | null
  adName: string | null
}

export async function loadInbox({ brandId, network, status, origin }: { brandId: string | null; network: StatsNetwork | null; status: StatusFilter; origin: OriginFilter }) {
  const supabase = await createClient()
  const { data: accountRows, error: accountsError } = await supabase
    .from('social_accounts')
    .select('id, brand_id, network, external_id, display_name, comments_error, comments_synced_at')
    .in('network', [...NETWORKS])
    .order('id')
  if (accountsError) throw new Error(accountsError.message)
  const all = (accountRows ?? []) as InboxAccount[]

  // Una cuenta en dos marcas guarda sus comentarios en una sola fila: el filtro de marca busca por cuenta real.
  const wanted = new Set(all.filter((a) => (!brandId || a.brand_id === brandId) && (!network || a.network === network)).map(accountKey))
  const accounts = all.filter((a) => wanted.has(accountKey(a)))
  const ids = accounts.map((a) => a.id)
  const keyById = new Map(accounts.map((a) => [a.id, accountKey(a)]))
  const firstByKey = new Map<string, InboxAccount>()
  const brandsByKey = new Map<string, string[]>()
  for (const a of accounts) {
    const key = accountKey(a)
    if (!firstByKey.has(key)) firstByKey.set(key, a)
    brandsByKey.set(key, [...(brandsByKey.get(key) ?? []), a.brand_id])
  }
  const empty = { threads: [], posts: new Map<string, InboxPost>(), accounts, firstByKey, brandsByKey, capped: false }
  if (!ids.length) return empty

  let matching = supabase.from('post_comments').select('external_post_id').in('social_account_id', ids).order('commented_at', { ascending: false }).limit(MATCHING_LIMIT)
  if (status === 'nuevos') matching = matching.eq('status', 'new').eq('is_own', false)
  if (status === 'respondidos') matching = matching.eq('status', 'answered')
  if (origin !== 'todos') {
    const { data: adPosts, error: adError } = await supabase.from('comment_posts').select('external_post_id').in('social_account_id', ids).eq('is_ad', true)
    if (adError) throw new Error(adError.message)
    const adIds = (adPosts ?? []).map((p) => p.external_post_id)
    if (origin === 'anuncios') {
      if (!adIds.length) return empty
      matching = matching.in('external_post_id', adIds)
    } else if (adIds.length) {
      matching = matching.not('external_post_id', 'in', `(${adIds.map((id) => `"${id}"`).join(',')})`)
    }
  }
  const { data: matched, error: matchError } = await matching
  if (matchError) throw new Error(matchError.message)
  const postIds = [...new Set((matched ?? []).map((m) => m.external_post_id))]
  if (!postIds.length) return empty

  const [comments, posts] = await Promise.all([
    supabase
      .from('post_comments')
      .select('id, social_account_id, external_comment_id, external_post_id, parent_external_id, author_name, text, commented_at, is_own, status')
      .in('social_account_id', ids)
      .in('external_post_id', postIds)
      .order('commented_at', { ascending: false })
      .limit(THREAD_ROWS_LIMIT),
    supabase.from('comment_posts').select('social_account_id, external_post_id, caption, permalink, thumbnail_url, is_ad, ad_name').in('social_account_id', ids).in('external_post_id', postIds),
  ])
  if (comments.error) throw new Error(comments.error.message)
  if (posts.error) throw new Error(posts.error.message)

  const rows: InboxComment[] = (comments.data ?? []).map((c) => ({
    id: c.id,
    accountKey: keyById.get(c.social_account_id)!,
    socialAccountId: c.social_account_id,
    externalCommentId: c.external_comment_id,
    externalPostId: c.external_post_id,
    parentExternalId: c.parent_external_id,
    authorName: c.author_name,
    text: c.text,
    commentedAt: c.commented_at,
    isOwn: c.is_own,
    status: c.status as CommentStatus,
  }))
  const postMap = new Map<string, InboxPost>((posts.data ?? []).map((p) => [
    `${keyById.get(p.social_account_id)}|${p.external_post_id}`,
    { caption: p.caption, permalink: p.permalink, thumbnailUrl: p.thumbnail_url, adName: p.is_ad ? p.ad_name ?? 'Anuncio' : null },
  ]))
  return { ...empty, threads: buildThreads(rows, status), posts: postMap, capped: (matched?.length ?? 0) >= MATCHING_LIMIT }
}
