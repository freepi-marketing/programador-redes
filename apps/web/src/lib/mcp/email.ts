export interface McpBrevoAccount {
  brand_id: string
  brand_name: string
  account_name: string
  status: string
  total_contacts: number | null
  last_synced_at: string | null
}

export interface McpBrevoCampaign {
  brand_name: string
  name: string
  subject: string
  status: string
  scheduled_at: string | null
  sent_at: string | null
  sent_count: number
  delivered_count: number
  trackable_views: number
  trackable_views_rate: number | null
  unique_clicks: number
  clickers: number
  hard_bounces: number
  soft_bounces: number
  unsubscriptions: number
  complaints: number
}

const NUM = new Intl.NumberFormat('es-MX')

function pct(value: number, total: number): string {
  if (total <= 0) return '0%'
  return `${((value / total) * 100).toFixed(1)}%`
}

function shortDate(iso: string | null): string {
  if (!iso) return 'sin fecha'
  return new Date(iso).toLocaleString('es-MX', {
    timeZone: 'America/Mexico_City',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function formatEmailStats(input: {
  days: number
  accounts: McpBrevoAccount[]
  scheduled: McpBrevoCampaign[]
  sent: McpBrevoCampaign[]
}): string {
  if (!input.accounts.length) {
    return 'No hay cuentas de Brevo conectadas. Conecta una API Key desde la página de cada marca.'
  }

  const lines: string[] = [`Email marketing (Brevo · últimos ${input.days} días):`, '']

  lines.push('Cuentas conectadas:')
  for (const a of input.accounts) {
    const contacts = a.total_contacts !== null ? `${NUM.format(a.total_contacts)} contactos` : 'contactos sin dato'
    const status = a.status === 'active' ? 'activa' : 'reconectar'
    lines.push(`- ${a.brand_name}: ${a.account_name} (${status}, ${contacts})`)
  }

  lines.push('')
  if (input.scheduled.length) {
    lines.push(`Campañas programadas (${input.scheduled.length}):`)
    for (const c of input.scheduled.slice(0, 15)) {
      lines.push(`- [${c.brand_name}] ${c.name} — ${shortDate(c.scheduled_at)} (${c.status === 'inProcess' ? 'enviando' : 'programada'})`)
    }
  } else {
    lines.push('Campañas programadas: ninguna.')
  }

  lines.push('')
  if (input.sent.length) {
    const totSent = input.sent.reduce((s, c) => s + c.sent_count, 0)
    const totDel = input.sent.reduce((s, c) => s + c.delivered_count, 0)
    const totReal = input.sent.reduce((s, c) => s + c.trackable_views, 0)
    const totClicks = input.sent.reduce((s, c) => s + c.unique_clicks, 0)
    const totBounces = input.sent.reduce((s, c) => s + c.hard_bounces + c.soft_bounces, 0)
    const totUnsubs = input.sent.reduce((s, c) => s + c.unsubscriptions, 0)
    lines.push(
      `Resumen enviadas (${input.sent.length}): ${NUM.format(totSent)} enviados · ${NUM.format(totReal)} aperturas reales sin Apple MPP (${pct(totReal, totDel)}) · ${NUM.format(totClicks)} clics únicos (${pct(totClicks, totDel)}) · ${NUM.format(totBounces)} rebotes · ${NUM.format(totUnsubs)} bajas`,
    )
    lines.push('')
    lines.push('Campañas enviadas:')
    for (const c of input.sent.slice(0, 20)) {
      const openRate = c.trackable_views_rate !== null
        ? `${c.trackable_views_rate.toFixed(1)}%`
        : pct(c.trackable_views, c.delivered_count)
      const bounces = c.hard_bounces + c.soft_bounces
      const alerts: string[] = []
      if (c.sent_count > 0 && bounces / c.sent_count >= 0.05) alerts.push('rebotes altos')
      if (c.complaints > 0) alerts.push(`${c.complaints} spam`)
      const flag = alerts.length ? ` ⚠ ${alerts.join(', ')}` : ''
      lines.push(
        `- [${c.brand_name}] ${c.name} (${shortDate(c.sent_at)}): ${NUM.format(c.sent_count)} env · ${NUM.format(c.trackable_views)} ap. reales (${openRate}) · ${NUM.format(c.unique_clicks)} clics (${pct(c.unique_clicks, c.delivered_count)}) · ${bounces} reb · ${c.unsubscriptions} bajas${flag}`,
      )
    }
  } else {
    lines.push(`Campañas enviadas en los últimos ${input.days} días: ninguna.`)
  }

  return lines.join('\n')
}

export const EMAIL_SCHEDULE_LOST = 'No sé si se programó en Brevo; revisa con get_email_stats antes de reintentar.'

export function formatEmailOptions(input: {
  brandName: string
  senders: Array<{ id: number; name: string; email: string }>
  lists: Array<{ id: number; name: string; totalSubscribers: number }>
}): string {
  const lines: string[] = [`Opciones de Brevo para ${input.brandName}:`, '']
  if (input.senders.length) {
    lines.push('Remitentes verificados:')
    for (const s of input.senders) {
      lines.push(`- ${s.name} <${s.email}>`)
    }
  } else {
    lines.push('Remitentes verificados: ninguno activo.')
  }
  lines.push('')
  if (input.lists.length) {
    lines.push('Listas de contactos (usa estos list_ids):')
    for (const l of input.lists) {
      lines.push(`- id ${l.id}: ${l.name} (${NUM.format(l.totalSubscribers)} contactos)`)
    }
  } else {
    lines.push('Listas de contactos: ninguna.')
  }
  return lines.join('\n')
}

export function formatEmailScheduleConfirmation(input: {
  confirmationId: string
  brand: string
  timezone: string
  name: string
  subject: string
  previewText?: string | null
  sender: string
  lists: string[]
  whenLocal: string
  testEmail?: string | null
}): string {
  return [
    `Programar campaña de email (Brevo) · ${input.brand}`,
    `Campaña: ${input.name}`,
    `Asunto: ${input.subject}`,
    input.previewText ? `Vista previa: ${input.previewText}` : '',
    `Remitente: ${input.sender}`,
    `Listas: ${input.lists.join(', ')}`,
    `Cuándo: ${input.whenLocal.replace('T', ' ')} (${input.timezone})`,
    input.testEmail ? `Correo de prueba al programar: ${input.testEmail}` : '',
    '',
    `Muestra este resumen a la persona tal cual. Solo si responde que sí, llama confirm con confirmation_id ${input.confirmationId} (vence en 10 minutos).`,
  ]
    .filter((line, i, all) => line !== '' || i === all.length - 2)
    .join('\n')
}
