'use server'

import { revalidatePath } from 'next/cache'
import { getMyRole } from '@/lib/auth/server-role'
import { buildCleanEmailHtml, normalizeRawEmailHtml } from '@/lib/brevo/html'
import { createBrandEmailCampaign, loadBrevoOptions } from '@/lib/brevo/service'
import { createService } from '@/lib/supabase/service'
import { TEAM_TZ, brandLocalToUtc } from '@/lib/time'

export async function fetchBrevoOptionsAction(brandId: string) {
  const role = await getMyRole()
  if (role !== 'admin' && role !== 'community') return { ok: false as const, error: 'Sin permiso.' }
  return loadBrevoOptions(createService(), brandId)
}

export interface SaveCampaignPayload {
  brandId: string
  brandName: string
  brandColor: string | null
  brandTimezone: string
  mode: 'clean' | 'html'
  name: string
  subject: string
  previewText: string
  senderName: string
  senderEmail: string
  listIds: number[]
  heading: string
  bodyText: string
  ctaLabel: string
  ctaUrl: string
  footerNote: string
  rawHtml: string
  /** 'draft' o 'schedule'. Nunca envía al momento. */
  intent: 'draft' | 'schedule'
  /** YYYY-MM-DDTHH:mm en la zona horaria de la marca (solo si intent === 'schedule'). */
  scheduledLocal: string
  testEmail: string
}

export async function saveEmailCampaignAction(payload: SaveCampaignPayload) {
  const role = await getMyRole()
  if (role !== 'admin' && role !== 'community') {
    return { ok: false as const, error: 'Sin permiso para crear campañas.' }
  }

  let scheduledAt: string | null = null
  if (payload.intent === 'schedule') {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(payload.scheduledLocal)) {
      return { ok: false as const, error: 'Elige una fecha y hora válida para programar.' }
    }
    scheduledAt = brandLocalToUtc(payload.scheduledLocal, payload.brandTimezone || TEAM_TZ)
  }

  const htmlContent =
    payload.mode === 'html'
      ? normalizeRawEmailHtml(payload.rawHtml)
      : buildCleanEmailHtml({
          brandName: payload.brandName,
          brandColor: payload.brandColor,
          heading: payload.heading,
          bodyText: payload.bodyText,
          ctaLabel: payload.ctaLabel,
          ctaUrl: payload.ctaUrl,
          footerNote: payload.footerNote,
        })

  const res = await createBrandEmailCampaign(createService(), {
    brandId: payload.brandId,
    name: payload.name,
    subject: payload.subject,
    previewText: payload.previewText,
    senderName: payload.senderName,
    senderEmail: payload.senderEmail,
    htmlContent,
    listIds: payload.listIds,
    scheduledAt,
    testEmail: payload.testEmail,
  })

  if (res.ok) revalidatePath('/estadisticas/email')
  return res
}
