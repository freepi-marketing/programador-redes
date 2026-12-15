import type { Db } from '@programador/db'
import { truncate } from '../notify/telegram'

const TEAM_TZ = 'America/Mexico_City'
const DAILY_HOUR = 9 // 9:00 am CDMX

export interface BrevoNotice {
  kind: 'brevo_sent' | 'brevo_alert' | 'brevo_daily'
  entity: string
  threshold: number
  text: string
}

const fmtDateTime = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TEAM_TZ })
const fmtNum = new Intl.NumberFormat('es-MX')

function pct(part: number, total: number): string {
  if (total <= 0) return '0%'
  return `${Math.round((part / total) * 1000) / 10}%`
}

/** Devuelve { dayNum: YYYYMMDD, hour: 0..23 } en hora de Ciudad de México. */
export function mxClock(now: Date): { dayNum: number; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TEAM_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '0'
  return {
    dayNum: Number(`${get('year')}${get('month')}${get('day')}`),
    hour: Number(get('hour')) % 24,
  }
}

export function createBrevoNotices({ db, siteUrl, now = () => new Date() }: { db: Db; siteUrl?: string; now?: () => Date }) {
  const panel = siteUrl ? `${siteUrl.replace(/\/+$/, '')}/estadisticas/email` : null

  return async function brevoNotices(): Promise<BrevoNotice[]> {
    const { data: accounts, error: accErr } = await db
      .from('brevo_accounts')
      .select('id, brand_id, account_name, total_contacts, created_at, brands(name)')
      .eq('status', 'active')
    if (accErr) throw accErr
    if (!accounts?.length) return []

    const accById = new Map(accounts.map((a) => [a.id, a]))
    const brandName = (accId: string) => {
      const a = accById.get(accId)
      const b = a?.brands
      const name = (Array.isArray(b) ? b[0] : b)?.name
      return name ?? a?.account_name ?? 'Email'
    }

    const { data: campaigns, error: campErr } = await db
      .from('brevo_campaigns')
      .select('*')
      .in('brevo_account_id', accounts.map((a) => a.id))
      .order('sent_at', { ascending: false })
      .limit(100)
    if (campErr) throw campErr

    const current = now()
    const nowMs = current.getTime()
    const notices: BrevoNotice[] = []

    for (const c of campaigns ?? []) {
      const acc = accById.get(c.brevo_account_id)
      if (!acc) continue
      const bName = brandName(c.brevo_account_id)

      // 1. Aviso inmediato cuando sale una campaña (solo campañas posteriores a conectar la cuenta y últimas 24 h).
      if (c.status === 'sent' && c.sent_at) {
        const sentMs = new Date(c.sent_at).getTime()
        const createdMs = new Date(acc.created_at).getTime()
        if (sentMs >= createdMs && nowMs - sentMs <= 24 * 3_600_000) {
          notices.push({
            kind: 'brevo_sent',
            entity: c.id,
            threshold: 0,
            text: [
              `📧 ¡Ya salió la campaña de email! (${bName})`,
              `${truncate(c.name, 100)}`,
              c.subject ? `Asunto: ${truncate(c.subject, 120)}` : null,
              c.sent_count > 0 ? `Enviados: ${fmtNum.format(c.sent_count)}` : null,
              panel,
            ].filter(Boolean).join('\n'),
          })
        }

        // 2. Alerta de salud: rebotes >= 5% (con mínimo 20 envíos) o quejas de spam en los últimos 3 días.
        if (sentMs >= createdMs && nowMs - sentMs <= 72 * 3_600_000 && c.sent_count >= 20) {
          const bounces = c.hard_bounces + c.soft_bounces
          const bounceRate = bounces / c.sent_count
          if (bounceRate >= 0.05 || c.complaints >= 1) {
            notices.push({
              kind: 'brevo_alert',
              entity: c.id,
              threshold: 0,
              text: [
                `⚠️ Alerta de entregabilidad en Brevo (${bName})`,
                `${truncate(c.name, 100)}`,
                `Rebotes: ${fmtNum.format(bounces)} (${pct(bounces, c.sent_count)}) · Spam: ${fmtNum.format(c.complaints)} · Bajas: ${fmtNum.format(c.unsubscriptions)}`,
                panel,
              ].filter(Boolean).join('\n'),
            })
          }
        }
      }
    }

    // 3. Resumen diario a partir de las 9:00 am CDMX (una sola vez al día).
    const { dayNum, hour } = mxClock(current)
    if (hour >= DAILY_HOUR) {
      const scheduled = (campaigns ?? [])
        .filter((c) => c.status === 'queued' || c.status === 'inProcess')
        .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? ''))
      const recentSent = (campaigns ?? [])
        .filter((c) => c.status === 'sent' && c.sent_at && nowMs - new Date(c.sent_at).getTime() <= 7 * 86_400_000)
        .slice(0, 5)

      const lines: string[] = ['📬 Resumen diario de Brevo']
      if (scheduled.length > 0) {
        lines.push('', `📅 Programadas (${scheduled.length}):`)
        for (const s of scheduled.slice(0, 5)) {
          const when = s.scheduled_at ? fmtDateTime.format(new Date(s.scheduled_at)) : 'sin fecha'
          lines.push(`• ${truncate(s.name, 70)} (${brandName(s.brevo_account_id)}) — ${when}`)
        }
      } else {
        lines.push('', '📅 Programadas: ninguna campaña en cola.')
      }

      if (recentSent.length > 0) {
        lines.push('', '📊 Enviadas recientes (métricas reales sin Apple MPP):')
        for (const r of recentSent) {
          const openRate = r.trackable_views_rate !== null ? `${r.trackable_views_rate}%` : pct(r.trackable_views, r.delivered_count || r.sent_count)
          const clickRate = pct(r.unique_clicks, r.delivered_count || r.sent_count)
          const bounces = r.hard_bounces + r.soft_bounces
          lines.push(
            `• ${truncate(r.name, 65)} (${brandName(r.brevo_account_id)}): ${fmtNum.format(r.sent_count)} env · ${fmtNum.format(r.trackable_views)} ap. reales (${openRate}) · ${fmtNum.format(r.unique_clicks)} clics (${clickRate}) · ${bounces} reb · ${r.unsubscriptions} bajas`,
          )
        }
      } else {
        lines.push('', '📊 Sin campañas enviadas en los últimos 7 días.')
      }

      if (panel) lines.push('', panel)

      notices.push({
        kind: 'brevo_daily',
        entity: 'daily',
        threshold: dayNum,
        text: lines.join('\n'),
      })
    }

    return notices
  }
}
