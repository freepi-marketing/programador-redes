import type { Db } from '@programador/db'
import type { Network } from '@programador/publishers/rules'
import { chunks } from '@/lib/supabase/chunks'
import { accountKey, type StatsNetwork } from '@/lib/stats/summary'
import type { AutoState } from './rules'
import { buildThreads, type CommentStatus, type InboxComment, type OriginFilter, type StatusFilter } from './threads'

const MATCHING_LIMIT = 100
const THREAD_ROWS_LIMIT = 1000
const NETWORKS = ['instagram', 'facebook', 'tiktok'] as const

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

export interface InboxFilters { brandId: string | null; network: StatsNetwork | null; status: StatusFilter; origin: OriginFilter }

/** Sin 'server-only' ni cookies: el panel le da su cliente y el MCP el del token de Claude. RLS decide qué se ve. */
export async function readInbox(supabase: Db, { brandId, network, status, origin }: InboxFilters) {
  let accountsQuery = supabase
    .from('social_accounts')
    .select('id, brand_id, network, external_id, display_name, comments_error, comments_synced_at')
    .in('network', network ? [network] : [...NETWORKS])
    .order('id')
  // Con marca, solo sus cuentas reales (y las mismas en otras marcas): PostgREST corta en 1000 filas.
  if (brandId) {
    const { data: own, error: ownError } = await supabase.from('social_accounts').select('external_id').eq('brand_id', brandId)
    if (ownError) throw new Error(ownError.message)
    accountsQuery = accountsQuery.in('external_id', [...new Set((own ?? []).map((a) => a.external_id))])
  }
  const { data: accountRows, error: accountsError } = await accountsQuery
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

  const { data: matched, error: matchError } = await supabase.rpc('inbox_matching_posts', { p_account_ids: ids, p_status: status, p_origin: origin, p_limit: MATCHING_LIMIT })
  if (matchError) throw new Error(matchError.message)
  const postIds = [...new Set((matched ?? []).map((m) => m.external_post_id))]
  if (!postIds.length) return empty

  // Por grupos de cuentas (la URL tiene límite); se junta, se reordena y se recorta.
  const groups = chunks(ids)
  const [commentResults, postResults] = await Promise.all([
    Promise.all(groups.map((group) => supabase
      .from('post_comments')
      .select('id, social_account_id, external_comment_id, external_post_id, parent_external_id, author_name, text, commented_at, is_own, status, auto_rule_id, auto_state, auto_error, dm_state, dm_error, comment_rules(name)')
      .in('social_account_id', group)
      .in('external_post_id', postIds)
      .order('commented_at', { ascending: false })
      .limit(THREAD_ROWS_LIMIT))),
    Promise.all(groups.map((group) => supabase.from('comment_posts').select('social_account_id, external_post_id, caption, permalink, thumbnail_url, is_ad, ad_name').in('social_account_id', group).in('external_post_id', postIds))),
  ])
  const failed = [...commentResults, ...postResults].find((r) => r.error)
  if (failed?.error) throw new Error(failed.error.message)
  const comments = { data: commentResults.flatMap((r) => r.data ?? []).sort((a, b) => b.commented_at.localeCompare(a.commented_at)).slice(0, THREAD_ROWS_LIMIT) }
  const posts = { data: postResults.flatMap((r) => r.data ?? []) }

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
    autoState: (c.auto_state ?? null) as AutoState | null,
    autoRuleId: c.auto_rule_id ?? null,
    autoRuleName: (c.comment_rules as { name: string } | null)?.name ?? null,
    autoError: c.auto_error ?? null,
    dmState: (c.dm_state ?? null) as AutoState | null,
    dmError: c.dm_error ?? null,
  }))
  const postMap = new Map<string, InboxPost>((posts.data ?? []).map((p) => [
    `${keyById.get(p.social_account_id)}|${p.external_post_id}`,
    { caption: p.caption, permalink: p.permalink, thumbnailUrl: p.thumbnail_url, adName: p.is_ad ? p.ad_name ?? 'Anuncio' : null },
  ]))
  return { ...empty, threads: buildThreads(rows, status), posts: postMap, capped: (matched?.length ?? 0) >= MATCHING_LIMIT }
}
