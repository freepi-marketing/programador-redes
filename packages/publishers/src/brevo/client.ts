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

export interface BrevoSender {
  id: number
  name: string
  email: string
  active: boolean
}

export interface BrevoContactList {
  id: number
  name: string
  totalSubscribers: number
}

export interface CreateBrevoCampaignInput {
  name: string
  subject: string
  previewText?: string | null
  sender: { name: string; email: string }
  htmlContent: string
  listIds?: number[]
  /** ISO-8601 con zona/UTC. Si se omite, Brevo la guarda como borrador. */
  scheduledAt?: string | null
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

  async function request<T>(
    method: 'GET' | 'POST',
    path: string,
    optsReq: { params?: Record<string, string | number | undefined>; body?: unknown } = {},
  ): Promise<T> {
    const url = new URL(`${BREVO_API}/${path.replace(/^\//, '')}`)
    for (const [k, v] of Object.entries(optsReq.params ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v))
    }
    const headers: Record<string, string> = { 'api-key': apiKey, accept: 'application/json' }
    let payload: string | undefined
    if (optsReq.body !== undefined) {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(optsReq.body)
    }
    const res = await doFetch(url, {
      method,
      headers,
      body: payload,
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

  const get = <T>(path: string, params: Record<string, string | number | undefined> = {}) =>
    request<T>('GET', path, { params })

  const post = <T>(path: string, body: unknown) => request<T>('POST', path, { body })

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

    async listSenders(): Promise<BrevoSender[]> {
      const data = await get<{ senders?: Array<{ id?: unknown; name?: unknown; email?: unknown; active?: unknown }> }>('senders')
      const out: BrevoSender[] = []
      for (const s of data.senders ?? []) {
        if (typeof s.id !== 'number' || typeof s.email !== 'string' || !s.email.trim()) continue
        out.push({
          id: s.id,
          name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : s.email.trim(),
          email: s.email.trim(),
          active: s.active !== false,
        })
      }
      return out.filter((s) => s.active)
    },

    async listContactLists(limit = 50): Promise<BrevoContactList[]> {
      const data = await get<{ lists?: Array<{ id?: unknown; name?: unknown; totalSubscribers?: unknown; uniqueSubscribers?: unknown }> }>('contacts/lists', {
        limit,
        sort: 'desc',
      })
      const out: BrevoContactList[] = []
      for (const l of data.lists ?? []) {
        if (typeof l.id !== 'number' || typeof l.name !== 'string') continue
        out.push({
          id: l.id,
          name: l.name.trim() || `Lista #${l.id}`,
          totalSubscribers: int(l.uniqueSubscribers ?? l.totalSubscribers),
        })
      }
      return out
    },

    async createEmailCampaign(input: CreateBrevoCampaignInput): Promise<{ id: number }> {
      const payload: Record<string, unknown> = {
        name: input.name.trim(),
        subject: input.subject.trim(),
        sender: { name: input.sender.name.trim(), email: input.sender.email.trim() },
        htmlContent: input.htmlContent,
      }
      if (input.previewText?.trim()) payload.previewText = input.previewText.trim()
      if (input.listIds?.length) payload.recipients = { listIds: input.listIds }
      if (input.scheduledAt) payload.scheduledAt = input.scheduledAt
      const data = await post<{ id?: unknown }>('emailCampaigns', payload)
      if (typeof data.id !== 'number' || !Number.isFinite(data.id)) {
        throw new BrevoError('Brevo no devolvió el id de la campaña creada.', 502)
      }
      return { id: data.id }
    },

    async sendTestEmail(campaignId: number, emailTo: string[]): Promise<void> {
      await post(`emailCampaigns/${campaignId}/sendTest`, { emailTo })
    },
  }
}

export type BrevoClient = ReturnType<typeof createBrevoClient>
