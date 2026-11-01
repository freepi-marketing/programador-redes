import type { Db } from '@programador/db'

type Row = Record<string, unknown>

const KEYS: Record<string, string[]> = {
  comment_posts: ['social_account_id', 'external_post_id'],
  ad_post_links: ['ad_account_external_id', 'ad_id'],
  ad_post_scans: ['ad_account_external_id'],
  ad_account_state: ['ad_account_external_id'],
  ad_campaign_state: ['ad_account_external_id', 'campaign_id'],
  ad_spend_daily: ['ad_account_external_id', 'campaign_id', 'day'],
  notifications_sent: ['kind', 'entity', 'threshold'],
}

/** Base en memoria con lo que usan los trabajos de anuncios. */
export function fakeTables(initial: Record<string, Row[]>) {
  const data: Record<string, Row[]> = Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, v.map((r) => ({ ...r }))]))
  const secretReads: string[] = []
  const db = {
    from(table: string) {
      data[table] ??= []
      const filters: ((r: Row) => boolean)[] = []
      let change: Row | null = null
      let removing = false
      let pendingUpsert: Row[] | null = null
      const q = {
        select: () => q,
        eq(c: string, v: unknown) { filters.push((r) => r[c] === v); return q },
        in(c: string, v: unknown[]) { filters.push((r) => v.includes(r[c])); return q },
        gte(c: string, v: string) { filters.push((r) => String(r[c]) >= v); return q },
        lte(c: string, v: string) { filters.push((r) => String(r[c]) <= v); return q },
        lt(c: string, v: string) { filters.push((r) => String(r[c]) < v); return q },
        not(c: string, _op: string, v: unknown) { filters.push((r) => r[c] !== v && r[c] !== undefined); return q },
        order: () => q,
        limit: () => q,
        range: () => q,
        update(value: Row) { change = value; return q },
        delete() { removing = true; return q },
        upsert(rows: Row | Row[], opts: { ignoreDuplicates?: boolean } = {}) {
          const list = Array.isArray(rows) ? rows : [rows]
          pendingUpsert = []
          for (const row of list) {
            const key = KEYS[table]!
            const existing = data[table]!.find((r) => key.every((k) => (r[k] ?? 0) === (row[k] ?? 0)))
            if (!existing) { const fresh = { threshold: table === 'notifications_sent' ? 0 : undefined, ...row }; if (table !== 'notifications_sent') delete fresh.threshold; data[table]!.push(fresh); pendingUpsert.push(row) }
            else if (!opts.ignoreDuplicates) { Object.assign(existing, row); pendingUpsert.push(row) }
          }
          return q
        },
        then(resolve: (r: { data: Row[] | null; error: null }) => void) {
          if (pendingUpsert) return resolve({ data: pendingUpsert, error: null })
          const rows = data[table]!.filter((r) => filters.every((f) => f(r)))
          if (removing) { data[table] = data[table]!.filter((r) => !rows.includes(r)); return resolve({ data: rows, error: null }) }
          if (change) for (const r of rows) Object.assign(r, change)
          resolve({ data: rows.map((r) => ({ ...r })), error: null })
        },
      }
      return q
    },
    rpc: async (_name: string, args: { p_id: string }) => { secretReads.push(args.p_id); return { data: `token-${args.p_id}`, error: null } },
  }
  return { db: db as unknown as Db, data, secretReads }
}
