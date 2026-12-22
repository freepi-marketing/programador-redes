import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { dayKeyInTz } from '@/lib/time'

/** Días (en la zona de cada marca) con publicaciones en el rango, para el calendario chico. */
export async function loadPostDays(fromIso: string, toIso: string, brandId?: string): Promise<string[]> {
  const supabase = await createClient()
  let query = supabase
    .from('posts')
    .select('scheduled_at, brands(timezone)')
    .is('deleted_at', null)
    .gte('scheduled_at', fromIso)
    .lt('scheduled_at', toIso)
  if (brandId) query = query.eq('brand_id', brandId)
  const { data } = await query
  const days = new Set<string>()
  for (const p of data ?? []) {
    if (p.scheduled_at && p.brands) days.add(dayKeyInTz(p.scheduled_at, p.brands.timezone))
  }
  return [...days].sort()
}

/** Suma del espacio usado por todas las marcas. */
export async function loadStorageBytes(): Promise<number> {
  const supabase = await createClient()
  const { data } = await supabase.rpc('media_storage_usage')
  return (data ?? []).reduce((sum, r) => sum + Number(r.bytes ?? 0), 0)
}

export interface MetaQuotaSnapshot {
  peakPct: number
  callCount: number
  totalCpuTime: number
  totalTime: number
  updatedAt: string | null
  pausedUntil: string | null
  queuedDms: number
}

/** Estado actual de la cuota de Meta (X-App-Usage), pausa activa y DMs en cola. */
export async function loadMetaQuota(): Promise<MetaQuotaSnapshot> {
  const supabase = await createClient()
  const nowIso = new Date().toISOString()
  const [{ data: quota }, { data: paused }, { count: queuedDms }] = await Promise.all([
    supabase.from('meta_app_quota').select('call_count, total_cputime, total_time, peak_pct, updated_at').eq('id', 1).maybeSingle(),
    supabase
      .from('social_accounts')
      .select('quota_high_until')
      .in('network', ['instagram', 'facebook'])
      .gt('quota_high_until', nowIso)
      .order('quota_high_until', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from('post_comments').select('id', { count: 'exact', head: true }).eq('dm_state', 'queued'),
  ])
  return {
    peakPct: quota?.peak_pct ?? 0,
    callCount: quota?.call_count ?? 0,
    totalCpuTime: quota?.total_cputime ?? 0,
    totalTime: quota?.total_time ?? 0,
    updatedAt: quota?.updated_at ?? null,
    pausedUntil: paused?.quota_high_until ?? null,
    queuedDms: queuedDms ?? 0,
  }
}
