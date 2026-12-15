export const BREVO_API = 'https://api.brevo.com/v3'

export class BrevoError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message)
    this.name = 'BrevoError'
  }
}

export interface BrevoAccountInfo {
  companyName: string
  email: string | null
  planType: string | null
}

export interface BrevoCampaign {
  externalId: number
  name: string
  subject: string
  status: string
  scheduledAt: string | null
  sentAt: string | null
  sentCount: number
  deliveredCount: number
  uniqueViews: number
  /** Aperturas reales excluyendo Apple Mail Privacy Protection (MPP). */
  trackableViews: number
  trackableViewsRate: number | null
  uniqueClicks: number
  clickers: number
  hardBounces: number
  softBounces: number
  unsubscriptions: number
  complaints: number
}

const int = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null)

interface RawCampaign {
  id?: unknown
  name?: unknown
  subject?: unknown
  status?: unknown
  scheduledAt?: unknown
  sentDate?: unknown
  statistics?: {
    globalStats?: {
      sent?: unknown
      delivered?: unknown
      uniqueViews?: unknown
      trackableViews?: unknown
      trackableViewsRate?: unknown
      uniqueClicks?: unknown
      clickers?: unknown
      hardBounces?: unknown
      softBounces?: unknown
      unsubscriptions?: unknown
      complaints?: unknown
    }
  }
}

export function createBrevoClient(apiKey: string, opts: { fetch?: typeof fetch; timeoutMs?: number } = {}) {
  const doFetch: typeof fetch = opts.fetch ?? ((input, init) => fetch(input, init))
  const timeoutMs = opts.timeoutMs ?? 20_000

  async function get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(`${BREVO_API}/${path.replace(/^\//, '')}`)
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) url.searchParams.set(k, String(v))
    }
    const res = await doFetch(url, {
      method: 'GET',
      headers: { 'api-key': apiKey, accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    const text = await res.text().catch(() => '')
    let body: Record<string, unknown> = {}
    try {
      body = text ? (JSON.parse(text) as Record<string, unknown>) : {}
    } catch {
      body = {}
    }
    if (!res.ok) {
      const msg = typeof body.message === 'string' && body.message ? body.message : `HTTP ${res.status}`
      const code = typeof body.code === 'string' ? body.code : undefined
      throw new BrevoError(msg, res.status, code)
    }
    return body as T
  }

  return {
    async getAccount(): Promise<BrevoAccountInfo> {
      const data = await get<{ companyName?: unknown; email?: unknown; plan?: Array<{ type?: unknown }> }>('account')
      const email = typeof data.email === 'string' && data.email.trim() ? data.email.trim() : null
      const company = typeof data.companyName === 'string' && data.companyName.trim() ? data.companyName.trim() : (email ?? 'Brevo')
      const planType = Array.isArray(data.plan) && typeof data.plan[0]?.type === 'string' ? data.plan[0].type : null
      return { companyName: company, email, planType }
    },

    async countContacts(): Promise<number | null> {
      const data = await get<{ count?: unknown }>('contacts', { limit: 1 })
      return typeof data.count === 'number' && Number.isFinite(data.count) ? data.count : null
    },

    async listCampaigns(query: { status?: 'sent' | 'queued' | 'inProcess' | 'draft' | 'suspended'; limit?: number } = {}): Promise<BrevoCampaign[]> {
      const data = await get<{ campaigns?: RawCampaign[] }>('emailCampaigns', {
        statistics: 'globalStats',
        status: query.status,
        limit: query.limit ?? 30,
        sort: 'desc',
      })
      const out: BrevoCampaign[] = []
      for (const c of data.campaigns ?? []) {
        if (typeof c.id !== 'number' || !Number.isFinite(c.id)) continue
        const s = c.statistics?.globalStats ?? {}
        out.push({
          externalId: c.id,
          name: typeof c.name === 'string' && c.name.trim() ? c.name.trim() : `Campaña #${c.id}`,
          subject: typeof c.subject === 'string' ? c.subject : '',
          status: typeof c.status === 'string' ? c.status : 'draft',
          scheduledAt: typeof c.scheduledAt === 'string' && c.scheduledAt ? c.scheduledAt : null,
          sentAt: typeof c.sentDate === 'string' && c.sentDate ? c.sentDate : null,
          sentCount: int(s.sent),
          deliveredCount: int(s.delivered),
          uniqueViews: int(s.uniqueViews),
          trackableViews: int(s.trackableViews),
          trackableViewsRate: num(s.trackableViewsRate),
          uniqueClicks: int(s.uniqueClicks),
          clickers: int(s.clickers),
          hardBounces: int(s.hardBounces),
          softBounces: int(s.softBounces),
          unsubscriptions: int(s.unsubscriptions),
          complaints: int(s.complaints),
        })
      }
      return out
    },
  }
}

export type BrevoClient = ReturnType<typeof createBrevoClient>
