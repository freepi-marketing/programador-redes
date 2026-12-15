import { readSecret, type Db } from '@programador/db'
import { BrevoError, createBrevoClient, sanitize } from '@programador/publishers'

const SYNC_COOLDOWN_MS = 30 * 60_000

/** Sincroniza campañas (programadas y enviadas) y conteo de contactos de cada cuenta de Brevo activa. */
export async function syncBrevo({
  db,
  force = false,
  log = console,
}: {
  db: Db
  force?: boolean
  log?: Pick<Console, 'error'>
}): Promise<void> {
  const { data: accounts, error } = await db
    .from('brevo_accounts')
    .select('id, brand_id, account_name, api_key_secret_id, last_synced_at')
    .eq('status', 'active')
  if (error) throw error
  if (!accounts?.length) return

  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()

  for (const acc of accounts) {
    if (!force && acc.last_synced_at && nowMs - new Date(acc.last_synced_at).getTime() < SYNC_COOLDOWN_MS) {
      continue
    }
    const apiKey = await readSecret(db, acc.api_key_secret_id)
    if (!apiKey) {
      await db.from('brevo_accounts').update({ status: 'needs_reconnect', last_error: 'Falta la API Key en Vault.', updated_at: nowIso }).eq('id', acc.id)
      continue
    }

    const client = createBrevoClient(apiKey)
    try {
      const [queued, inProcess, sent, contacts] = await Promise.all([
        client.listCampaigns({ status: 'queued', limit: 20 }),
        client.listCampaigns({ status: 'inProcess', limit: 10 }),
        client.listCampaigns({ status: 'sent', limit: 30 }),
        client.countContacts().catch(() => null),
      ])

      const all = [...queued, ...inProcess, ...sent]
      const unique = new Map(all.map((c) => [c.externalId, c]))

      if (unique.size > 0) {
        const rows = [...unique.values()].map((c) => ({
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
          synced_at: nowIso,
        }))
        await db.from('brevo_campaigns').upsert(rows, { onConflict: 'brevo_account_id,external_id' })
      }

      await db
        .from('brevo_accounts')
        .update({
          ...(contacts !== null ? { total_contacts: contacts } : {}),
          last_synced_at: nowIso,
          last_error: null,
          updated_at: nowIso,
        })
        .eq('id', acc.id)
    } catch (err) {
      const msg = sanitize(err instanceof Error ? err.message : 'Error al sincronizar Brevo', apiKey)
      log.error(`[sync-brevo] ${acc.account_name}: ${msg}`)
      const isAuth = err instanceof BrevoError && (err.status === 401 || err.status === 403)
      await db
        .from('brevo_accounts')
        .update({
          ...(isAuth ? { status: 'needs_reconnect' } : {}),
          last_error: isAuth ? 'Brevo rechazó la API Key. Vuelve a conectarla.' : msg.slice(0, 300),
          updated_at: nowIso,
        })
        .eq('id', acc.id)
    }
  }
}
