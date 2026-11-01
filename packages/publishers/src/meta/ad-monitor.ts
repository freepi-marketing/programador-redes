import { businessUsage, num } from '../stats/graph-reader'
import { isMetaPermission } from './errors'
import { GraphError, type CallOptions, type GraphClient, type GraphParams } from './graph'

// Documentación de monedas de Meta: estas tienen offset 1; todas las demás, 100.
const OFFSET_ONE = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND'])
const USAGE_LIMIT = 75
const PAGE = 200
const MAX_PAGES = 10
const IDS_PER_CALL = 50
const CONFIRMED_AD_FIELDS = 'id,name,effective_status,created_time,creative{effective_object_story_id,effective_instagram_media_id}'
// Documentados, sin probar con una llamada real: si Meta los rechaza se sigue con los confirmados.
const FULL_AD_FIELDS = 'id,name,effective_status,created_time,creative{effective_object_story_id,effective_instagram_media_id,source_instagram_media_id,instagram_user_id}'

/** amount_spent, balance, spend_cap y presupuestos vienen en la unidad mínima de la moneda. */
export function fromMinorUnits(value: string | number | null | undefined, currency: string): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return OFFSET_ONE.has(currency) ? n : Math.round(n) / 100
}

function headerUsage(header: string | null, keys: string[]): number {
  if (!header) return 0
  try {
    const parsed = JSON.parse(header) as Record<string, unknown>
    return Math.max(0, ...keys.map((k) => num(parsed[k]) ?? 0))
  } catch {
    return 0
  }
}

export function adsUsage(res: Response): number {
  return Math.max(
    businessUsage(res.headers.get('x-business-use-case-usage')),
    headerUsage(res.headers.get('x-ad-account-usage'), ['acc_id_util_pct']),
    headerUsage(res.headers.get('x-fb-ads-insights-throttle'), ['app_id_util_pct', 'acc_id_util_pct']),
  )
}

export interface AdAccountSnapshot {
  currency: string
  timezoneName: string
  accountStatus: number
  amountSpent: number | null
  /** null = sin tope (Meta manda 0). */
  spendCap: number | null
  balance: number | null
}

export interface CampaignSpendRow {
  campaignId: string
  campaignName: string
  day: string
  spend: number
  currency: string
}

export interface CampaignSnapshot {
  id: string
  name: string
  effectiveStatus: string
  dailyBudget: number | null
  lifetimeBudget: number | null
  stopTime: string | null
}

export interface AdLink {
  adId: string
  name: string
  effectiveStatus: string | null
  createdTime: string | null
  storyId: string | null
  instagramMediaId: string | null
  instagramUserId: string | null
}

interface RawAd {
  id: string
  name?: string
  effective_status?: string
  created_time?: string
  creative?: { effective_object_story_id?: string; effective_instagram_media_id?: string; source_instagram_media_id?: string; instagram_user_id?: string }
}

const toLink = (a: RawAd): AdLink => ({
  adId: a.id,
  name: a.name ?? '',
  effectiveStatus: a.effective_status ?? null,
  createdTime: a.created_time ?? null,
  storyId: a.creative?.effective_object_story_id ?? null,
  // El de origen es el orgánico: así un orgánico promocionado no se vuelve otra publicación.
  instagramMediaId: a.creative?.source_instagram_media_id ?? a.creative?.effective_instagram_media_id ?? null,
  instagramUserId: a.creative?.instagram_user_id ?? null,
})

/** Solo un rechazo de campo justifica reintentar sin los campos sin confirmar: el 100 también es "id inválido". */
const isFieldRejection = (err: unknown) => err instanceof GraphError && err.code === 100 && /\bfield/i.test(err.message)

interface Page<T> {
  data?: T[]
  paging?: { next?: string }
}

/** Lecturas de una cuenta publicitaria. Solo GET: aquí no hay nada que cambie algo en Meta. */
export function adMonitor(graph: GraphClient, token: string, adAccountId: string) {
  let over = false
  let adFields = FULL_AD_FIELDS
  const call: CallOptions = { onResponse: (res) => { if (adsUsage(res) > USAGE_LIMIT) over = true } }
  const get = <T>(path: string, params: GraphParams) => graph.get<T>(path, { ...params, access_token: token }, call)

  /** De `paging.next` solo sirven los parámetros, nunca su host ni su token. */
  async function pages<T>(path: string, params: GraphParams): Promise<{ items: T[]; complete: boolean }> {
    const items: T[] = []
    let current = params
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data, paging } = await get<Page<T>>(path, current)
      items.push(...(data ?? []))
      if (!paging?.next || !data?.length) return { items, complete: true }
      if (over) return { items, complete: false }
      const next = new URL(paging.next)
      next.searchParams.delete('access_token')
      next.searchParams.delete('appsecret_proof')
      current = Object.fromEntries(next.searchParams)
    }
    return { items, complete: false }
  }

  async function withAdFields<T>(read: (fields: string) => Promise<T>): Promise<T> {
    try {
      return await read(adFields)
    } catch (err) {
      if (adFields === CONFIRMED_AD_FIELDS || !isFieldRejection(err)) throw err
      adFields = CONFIRMED_AD_FIELDS
      return read(adFields)
    }
  }

  return {
    overQuota: () => over,

    async account(): Promise<AdAccountSnapshot> {
      const a = await get<{ currency: string; timezone_name: string; account_status: number; amount_spent?: string; spend_cap?: string; balance?: string }>(adAccountId, {
        fields: 'currency,timezone_name,account_status,amount_spent,spend_cap,balance',
      })
      const cap = fromMinorUnits(a.spend_cap, a.currency)
      return {
        currency: a.currency,
        timezoneName: a.timezone_name,
        accountStatus: a.account_status,
        amountSpent: fromMinorUnits(a.amount_spent, a.currency),
        spendCap: cap === 0 ? null : cap,
        balance: fromMinorUnits(a.balance, a.currency),
      }
    },

    /** `complete` = se leyeron todas las páginas: sin eso no se puede borrar ni dar por fresco. */
    async campaignSpend(since: string, until: string): Promise<{ rows: CampaignSpendRow[]; complete: boolean }> {
      const { items, complete } = await pages<{ campaign_id: string; campaign_name?: string; spend?: string; account_currency: string; date_start: string }>(`${adAccountId}/insights`, {
        level: 'campaign',
        time_increment: 1,
        time_range: JSON.stringify({ since, until }),
        fields: 'campaign_id,campaign_name,spend,account_currency',
        limit: PAGE,
      })
      const rows = items.flatMap((r) => {
        const spend = Number(r.spend)
        return r.spend !== undefined && Number.isFinite(spend)
          ? [{ campaignId: r.campaign_id, campaignName: r.campaign_name ?? '', day: r.date_start, spend, currency: r.account_currency }]
          : []
      })
      return { rows, complete }
    },

    /** `complete` = se vio la lista entera: solo entonces una ausencia significa algo. */
    async campaigns(currency: string): Promise<{ campaigns: CampaignSnapshot[]; complete: boolean }> {
      const { items, complete } = await pages<{ id: string; name?: string; effective_status: string; daily_budget?: string; lifetime_budget?: string; stop_time?: string }>(`${adAccountId}/campaigns`, {
        fields: 'id,name,effective_status,daily_budget,lifetime_budget,stop_time',
        limit: PAGE,
      })
      return {
        complete,
        campaigns: items.map((c) => ({
          id: c.id,
          name: c.name ?? '',
          effectiveStatus: c.effective_status,
          dailyBudget: fromMinorUnits(c.daily_budget, currency),
          lifetimeBudget: fromMinorUnits(c.lifetime_budget, currency),
          stopTime: c.stop_time ?? null,
        })),
      }
    },

    activeAds(): Promise<AdLink[]> {
      return withAdFields(async (fields) => (await pages<RawAd>(`${adAccountId}/ads`, { fields, effective_status: JSON.stringify(['ACTIVE']), limit: PAGE })).items.map(toLink))
    },

    async adsWithRecentSpend(): Promise<string[]> {
      const { items } = await pages<{ ad_id: string; spend?: string }>(`${adAccountId}/insights`, { level: 'ad', date_preset: 'last_30d', fields: 'ad_id,spend', limit: PAGE })
      return items.filter((r) => Number(r.spend) > 0).map((r) => r.ad_id)
    },

    /** Un id malo no tumba el lote (100: se parte a la mitad). 10/200 sobre un lote: se detiene, no se multiplica. */
    adsByIds(ids: string[]): Promise<{ ads: AdLink[]; failed: string[]; stopped: boolean }> {
      return withAdFields(async (fields) => {
        const ads: AdLink[] = []
        const failed: string[] = []
        let stopped = false
        async function read(chunk: string[]): Promise<void> {
          if (over || stopped || !chunk.length) return
          try {
            if (chunk.length === 1) {
              ads.push(toLink(await get<RawAd>(chunk[0]!, { fields })))
              return
            }
            const found = await get<Record<string, RawAd>>('', { ids: chunk.join(','), fields })
            for (const id of chunk) {
              if (found[id]) ads.push(toLink(found[id]!))
              else failed.push(id)
            }
          } catch (err) {
            if (isFieldRejection(err) && adFields !== CONFIRMED_AD_FIELDS) throw err
            const badParam = err instanceof GraphError && err.code === 100
            if (!badParam && !isMetaPermission(err)) throw err
            if (chunk.length === 1) {
              failed.push(chunk[0]!)
            } else if (badParam) {
              const half = Math.ceil(chunk.length / 2)
              await read(chunk.slice(0, half))
              await read(chunk.slice(half))
            } else {
              stopped = true
            }
          }
        }
        for (let i = 0; i < ids.length; i += IDS_PER_CALL) await read(ids.slice(i, i + IDS_PER_CALL))
        return { ads, failed, stopped }
      })
    },
  }
}

export type AdMonitor = ReturnType<typeof adMonitor>
