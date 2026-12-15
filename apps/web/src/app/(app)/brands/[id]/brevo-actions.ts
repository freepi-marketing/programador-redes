'use server'

import { revalidatePath } from 'next/cache'
import { getMyRole } from '@/lib/auth/server-role'
import { connectBrevoAccount, disconnectBrevoAccount, syncBrandBrevo } from '@/lib/brevo/service'
import { createService } from '@/lib/supabase/service'

export type BrevoFormState = { error?: string; saved?: boolean }

function refresh(brandId: string) {
  revalidatePath(`/brands/${brandId}`)
  revalidatePath('/estadisticas/email')
}

export async function saveBrevoKeyAction(brandId: string, _prev: BrevoFormState, formData: FormData): Promise<BrevoFormState> {
  if ((await getMyRole()) !== 'admin') return { error: 'Solo un administrador puede conectar Brevo.' }
  const res = await connectBrevoAccount(createService(), brandId, String(formData.get('api_key') ?? ''))
  if (!res.ok) return { error: res.error }
  refresh(brandId)
  return { saved: true }
}

export async function syncBrevoAction(brandId: string): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const role = await getMyRole()
  if (role !== 'admin' && role !== 'community') return { ok: false, error: 'Sin permiso.' }
  const res = await syncBrandBrevo(createService(), brandId)
  if (res.ok) refresh(brandId)
  return res
}

export async function disconnectBrevoAction(brandId: string): Promise<{ error?: string }> {
  if ((await getMyRole()) !== 'admin') return { error: 'Solo un administrador puede desconectar Brevo.' }
  await disconnectBrevoAccount(createService(), brandId)
  refresh(brandId)
  return {}
}
