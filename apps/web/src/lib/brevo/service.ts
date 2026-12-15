import 'server-only'
import { deleteSecret, readSecret, storeSecret, type Db } from '@programador/db'
import { BrevoError, createBrevoClient, sanitize } from '@programador/publishers'

export interface BrevoAccountRow {
  id: string
  brand_id: string
  account_name: string
  account_email: string | null
  plan_type: string | null
  status: string
  total_contacts: number | null
  last_synced_at: string | null
  last_error: string | null
}

export interface BrevoCampaignRow {
  id: string
  brevo_account_id: string
  brand_id: string
  external_id: number
  name: string
  subject: string
  status: string
  scheduled_at: string | null
  sent_at: string | null
  sent_count: number
  delivered_count: number
  unique_views: number
  trackable_views: number
  trackable_views_rate: number | null
  unique_clicks: number
  clickers: number
  hard_bounces: number
  soft_bounces: number
  unsubscriptions: number
  complaints: number
}

export async function connectBrevoAccount(
  service: Db,
  brandId: string,
  rawKey: string,
): Promise<{ ok: true; accountName: string } | { ok: false; error: string }> {
  const apiKey = rawKey.trim()
  if (!apiKey) return { ok: false, error: 'Pega la API Key v3 de Brevo.' }
  const client = createBrevoClient(apiKey)
  let info: { companyName: string; email: string | null; planType: string | null }
  try {
    info = await client.getAccount()
  } catch (err) {
    if (err instanceof BrevoError && (err.status === 401 || err.status === 403)) {
      return { ok: false, error: 'Brevo rechazó la API Key. Revisa que sea una llave v3 activa.' }
    }
    const detail = sanitize(err instanceof Error ? err.message : 'Error al conectar con Brevo', apiKey)
    return { ok: false, error: `No se pudo validar en Brevo: ${detail}` }
  }

  const { data: prev } = await service.from('brevo_accounts').select('id, api_key_secret_id').eq('brand_id', brandId).maybeSingle()
  const secretId = await storeSecret(service, apiKey)
  const now = new Date().toISOString()

  if (prev) {
    await service
      .from('brevo_accounts')
      .update({
        account_name: info.companyName,
        account_email: info.email,
        plan_type: info.planType,
        api_key_secret_id: secretId,
        status: 'active',
        last_error: null,
        updated_at: now,
      })
      .eq('id', prev.id)
    if (prev.api_key_secret_id && prev.api_key_secret_id !== secretId) {
      await deleteSecret(service, prev.api_key_secret_id).catch(() => undefined)
    }
  } else {
    await service.from('brevo_accounts').insert({
      brand_id: brandId,
      account_name: info.companyName,
      account_email: info.email,
      plan_type: info.planType,
      api_key_secret_id: secretId,
      status: 'active',
      updated_at: now,
    })
  }

  // Sincronización inicial inmediata para que ya se vean las campañas al conectar.
  await syncBrandBrevo(service, brandId).catch(() => undefined)
  return { ok: true, accountName: info.companyName }
}

export async function disconnectBrevoAccount(service: Db, brandId: string): Promise<void> {
  const { data: prev } = await service.from('brevo_accounts').select('id, api_key_secret_id').eq('brand_id', brandId).maybeSingle()
  if (!prev) return
  await service.from('brevo_accounts').delete().eq('id', prev.id)
  if (prev.api_key_secret_id) {
    await deleteSecret(service, prev.api_key_secret_id).catch(() => undefined)
  }
}

export async function syncBrandBrevo(service: Db, brandId: string): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const { data: acc } = await service
    .from('brevo_accounts')
    .select('id, brand_id, api_key_secret_id')
    .eq('brand_id', brandId)
    .maybeSingle()
  if (!acc) return { ok: false, error: 'Esta marca no tiene cuenta de Brevo conectada.' }
  const apiKey = await readSecret(service, acc.api_key_secret_id)
  if (!apiKey) return { ok: false, error: 'Falta la API Key en Vault. Reconecta Brevo.' }

  const client = createBrevoClient(apiKey)
  const now = new Date().toISOString()
  try {
    const [queued, inProcess, sent, contacts] = await Promise.all([
      client.listCampaigns({ status: 'queued', limit: 20 }),
      client.listCampaigns({ status: 'inProcess', limit: 10 }),
      client.listCampaigns({ status: 'sent', limit: 30 }),
      client.countContacts().catch(() => null),
    ])
    const unique = new Map([...queued, ...inProcess, ...sent].map((c) => [c.externalId, c]))
    if (unique.size > 0) {
      await service.from('brevo_campaigns').upsert(
        [...unique.values()].map((c) => ({
          brevo_account_id: acc.id,
          brand_id: acc.brand_id,
          external_id: c.externalId,
          name: c.name,
          subject: c.subject,
          status: c.status,
          scheduled_at: c.scheduledAt,
          sent_at: c.sentAt,
          sent_count: c.sentCount,
          delivered_count: c.deliveredCount,
          unique_views: c.uniqueViews,
          trackable_views: c.trackableViews,
          trackable_views_rate: c.trackableViewsRate,
          unique_clicks: c.uniqueClicks,
          clickers: c.clickers,
          hard_bounces: c.hardBounces,
          soft_bounces: c.softBounces,
          unsubscriptions: c.unsubscriptions,
          complaints: c.complaints,
          synced_at: now,
        })),
        { onConflict: 'brevo_account_id,external_id' },
      )
    }
    await service
      .from('brevo_accounts')
      .update({
        ...(contacts !== null ? { total_contacts: contacts } : {}),
        status: 'active',
        last_synced_at: now,
        last_error: null,
        updated_at: now,
      })
      .eq('id', acc.id)
    return { ok: true, count: unique.size }
  } catch (err) {
    const detail = sanitize(err instanceof Error ? err.message : 'Error al sincronizar Brevo', apiKey)
    const isAuth = err instanceof BrevoError && (err.status === 401 || err.status === 403)
    await service
      .from('brevo_accounts')
      .update({
        ...(isAuth ? { status: 'needs_reconnect' } : {}),
        last_error: isAuth ? 'Brevo rechazó la API Key.' : detail.slice(0, 300),
        updated_at: now,
      })
      .eq('id', acc.id)
    return { ok: false, error: isAuth ? 'Brevo rechazó la API Key.' : detail }
  }
}

export async function loadBrevoStats(
  db: Db,
  filters: { brandId?: string | null; days?: number | null },
): Promise<{ accounts: BrevoAccountRow[]; scheduled: BrevoCampaignRow[]; sent: BrevoCampaignRow[] }> {
  let accQ = db
    .from('brevo_accounts')
    .select('id, brand_id, account_name, account_email, plan_type, status, total_contacts, last_synced_at, last_error')
    .order('account_name')
  if (filters.brandId) accQ = accQ.eq('brand_id', filters.brandId)

  let campQ = db.from('brevo_campaigns').select('*').order('sent_at', { ascending: false }).limit(150)
  if (filters.brandId) campQ = campQ.eq('brand_id', filters.brandId)

  const [{ data: accounts }, { data: campaigns }] = await Promise.all([accQ, campQ])
  const all = (campaigns ?? []) as BrevoCampaignRow[]
  const cutoffMs = filters.days ? Date.now() - filters.days * 86_400_000 : null

  const scheduled = all
    .filter((c) => c.status === 'queued' || c.status === 'inProcess')
    .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? ''))
  const sent = all
    .filter((c) => c.status === 'sent' && (!cutoffMs || (c.sent_at && new Date(c.sent_at).getTime() >= cutoffMs)))
    .sort((a, b) => (b.sent_at ?? '').localeCompare(a.sent_at ?? ''))

  return { accounts: (accounts ?? []) as BrevoAccountRow[], scheduled, sent }
}
