import type { Db } from '@programador/db'
import { TelegramError, type Telegram } from '../notify/telegram'
import { dueWeek, formatReport, localMidnight, REPORT_TZ, type BrandWeek, type ReportPost, type Week } from './weekly-report-format'

export type WriteInsight = (input: { brand: string; report: string; captions: string[] }) => Promise<string | null>

interface Deps {
  db: Db
  telegram: Telegram
  siteUrl?: string
  writeInsight?: WriteInsight
  now?: () => number
  log?: Pick<Console, 'error' | 'log'>
}

const KIND = 'weekly_report'
const TOP = 2
const SCHEDULED = ['scheduled', 'pending_approval'] as const
const FAILED: string[] = ['failed', 'expired']

const iso = (day: string) => new Date(localMidnight(day, REPORT_TZ)).toISOString()
const sum = (values: (number | null)[]) => (values.some((v) => v !== null) ? values.reduce<number>((a, v) => a + (v ?? 0), 0) : null)

interface StatRow {
  external_post_id: string
  published_at: string
  caption: string
  permalink: string | null
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  social_accounts: { network: string } | null
}

/** Lo de una marca en la semana. Todo lo que se lee es de la base: nada sale a las redes. */
export async function collectBrandWeek(db: Db, brand: { id: string; name: string }, week: Week, siteUrl?: string): Promise<BrandWeek> {
  const [startIso, nextIso, prevIso] = [iso(week.start), iso(week.nextStart), iso(week.prevStart)]
  const followAfter = localMidnight(week.nextStart, REPORT_TZ)

  const [stats, weekPosts, followers, pautas, upcoming, undated, autoSent] = await Promise.all([
    db.from('post_stats')
      .select('external_post_id, published_at, caption, permalink, views, likes, comments, shares, saves, social_accounts(network)')
      .eq('brand_id', brand.id).gte('published_at', prevIso).lt('published_at', nextIso),
    db.from('posts').select('id, post_targets(status)').eq('brand_id', brand.id).is('deleted_at', null).gte('scheduled_at', startIso).lt('scheduled_at', nextIso),
    db.from('account_stats_daily')
      .select('day, followers, social_account_id, social_accounts(network, external_id)')
      .eq('brand_id', brand.id).gte('day', week.prevStart).lte('day', week.end),
    db.from('pautas').select('id, name, budget, price, ends_on')
      .eq('brand_id', brand.id).eq('cancelled', false).lte('starts_on', week.end).or(`ends_on.is.null,ends_on.gte.${week.start}`),
    db.from('posts').select('id, post_targets!inner(status)').eq('brand_id', brand.id).is('deleted_at', null)
      .gte('scheduled_at', nextIso).lt('scheduled_at', new Date(followAfter + 7 * 864e5).toISOString()).in('post_targets.status', SCHEDULED),
    db.from('posts').select('id, post_targets(status)').eq('brand_id', brand.id).is('deleted_at', null).is('scheduled_at', null),
    db.from('post_comments').select('id', { count: 'exact', head: true })
      .eq('brand_id', brand.id).eq('auto_state', 'sent').gte('replied_at', startIso).lt('replied_at', nextIso),
  ])
  for (const r of [stats, weekPosts, followers, pautas, upcoming, undated, autoSent]) if (r.error) throw r.error

  // Una misma publicación puede llegar dos veces si la cuenta está conectada por dos caminos.
  const seen = new Set<string>()
  const rows = ((stats.data ?? []) as unknown as StatRow[]).filter((r) => {
    const k = `${r.social_accounts?.network}:${r.external_post_id}`
    if (seen.has(k)) return false
    seen.add(k)
    return r.social_accounts?.network !== 'linkedin'
  })
  const thisWeek = rows.filter((r) => r.published_at >= startIso)
  const lastWeek = rows.filter((r) => r.published_at < startIso)
  const interactions = (list: StatRow[]) => sum(list.map((r) => sum([r.likes, r.comments, r.shares, r.saves])))

  const published: Record<string, number> = {}
  for (const r of thisWeek) {
    const n = r.social_accounts?.network ?? 'otra'
    published[n] = (published[n] ?? 0) + 1
  }

  // Seguidores: el último dato de la semana contra el último de antes de que empezara, por cuenta.
  const byAccount = new Map<string, { network: string; last?: { day: string; f: number }; base?: { day: string; f: number } }>()
  for (const r of (followers.data ?? []) as unknown as { day: string; followers: number | null; social_accounts: { network: string; external_id: string } | null }[]) {
    if (r.followers === null || !r.social_accounts) continue
    const key = `${r.social_accounts.network}:${r.social_accounts.external_id}`
    const entry = byAccount.get(key) ?? { network: r.social_accounts.network }
    const slot = r.day >= week.start ? 'last' : 'base'
    if (!entry[slot] || entry[slot]!.day < r.day) entry[slot] = { day: r.day, f: r.followers }
    byAccount.set(key, entry)
  }
  const perNetwork = new Map<string, { total: number; delta: number | null }>()
  for (const a of byAccount.values()) {
    const latest = a.last ?? a.base
    if (!latest) continue
    const current = perNetwork.get(a.network) ?? { total: 0, delta: 0 }
    current.total += latest.f
    current.delta = current.delta === null || !a.last || !a.base ? null : current.delta + (a.last.f - a.base.f)
    perNetwork.set(a.network, current)
  }

  const pautaRows = pautas.data ?? []
  const costs = pautaRows.length ? await db.from('pauta_costs').select('pauta_id, cost').in('pauta_id', pautaRows.map((p) => p.id)) : { data: [], error: null }
  if (costs.error) throw costs.error
  const costOf = new Map((costs.data ?? []).map((c) => [c.pauta_id, c.cost === null ? null : Number(c.cost)]))

  const top: ReportPost[] = [...thisWeek]
    .filter((r) => r.views !== null)
    .sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
    .slice(0, TOP)
    .map((r) => ({ network: r.social_accounts?.network ?? '', caption: r.caption, permalink: r.permalink, views: r.views, saves: r.saves }))

  const sundayStart = iso(week.end)
  return {
    brand: brand.name,
    week,
    published,
    failed: (weekPosts.data ?? []).flatMap((p) => p.post_targets ?? []).filter((t) => FAILED.includes(t.status)).length,
    views: sum(thisWeek.map((r) => r.views)),
    prevViews: sum(lastWeek.map((r) => r.views)),
    interactions: interactions(thisWeek),
    prevInteractions: interactions(lastWeek),
    saves: sum(thisWeek.map((r) => r.saves)),
    followers: [...perNetwork].map(([network, v]) => ({ network, ...v })),
    top,
    pautas: pautaRows.map((p) => ({ name: p.name, cost: costOf.get(p.id) ?? null, budget: p.budget === null ? (p.price === null ? null : Number(p.price)) : Number(p.budget) })),
    scheduledNext: new Set((upcoming.data ?? []).map((p) => p.id)).size,
    undatedDrafts: (undated.data ?? []).filter((p) => (p.post_targets ?? []).every((t) => t.status === 'draft')).length,
    lateInWeek: thisWeek.some((r) => r.published_at >= sundayStart),
    statsUrl: siteUrl ? `${siteUrl.replace(/\/+$/, '')}/estadisticas?marca=${brand.id}&periodo=7` : null,
    autoReplies: autoSent.count ?? 0,
  }
}

/** Los lunes a las 9:00 (hora de CDMX): un mensaje por marca con la semana anterior. Nunca se repite. */
export async function sendWeeklyReports({ db, telegram, siteUrl, writeInsight, now = Date.now, log = console }: Deps): Promise<void> {
  const week = dueWeek(now())
  if (!week || telegram.paused()) return
  const { data: brands, error } = await db.from('brands').select('id, name, social_accounts!inner(id)').order('name')
  if (error) throw error
  const { data: sent, error: sentError } = await db.from('notifications_sent').select('entity').eq('kind', KIND).eq('threshold', week.key)
  if (sentError) throw sentError
  const done = new Set((sent ?? []).map((s) => s.entity))

  for (const brand of brands ?? []) {
    if (done.has(brand.id)) continue
    const report = await collectBrandWeek(db, brand, week, siteUrl)
    const hasPosts = Object.keys(report.published).length > 0
    if (writeInsight && hasPosts) {
      report.insight = await writeInsight({ brand: brand.name, report: formatReport(report), captions: report.top.map((p) => p.caption) })
    }
    // La llave va antes del envío: si se corta a la mitad, se pierde este reporte pero nunca se duplica.
    const { data: claimed, error: claimError } = await db.from('notifications_sent')
      .upsert({ kind: KIND, entity: brand.id, threshold: week.key }, { onConflict: 'kind,entity,threshold', ignoreDuplicates: true })
      .select('entity')
    if (claimError) throw claimError
    if (!claimed?.length) continue
    try {
      await telegram.send(formatReport(report))
      log.log(`[weekly-report] ${brand.name}: enviado (semana ${week.start})`)
    } catch (err) {
      if (err instanceof TelegramError && err.kind === 'retry') {
        await db.from('notifications_sent').delete().eq('kind', KIND).eq('entity', brand.id).eq('threshold', week.key)
      }
      throw err
    }
  }
}
