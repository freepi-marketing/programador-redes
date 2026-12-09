import { linkedInEnabled } from '@/lib/linkedin'
import { notionToken } from '@/lib/notion/config'
import { withAvatars } from '@/lib/posts/queries'
import { createClient } from '@/lib/supabase/server'
import { zernioEnabled } from '@/lib/zernio'
import { accountHealth, adAccountHealth, reconnectPath, workerHealth, worst, type Health, type Verdict } from './health'

export interface AccountRow extends Verdict {
  id: string
  network: string
  name: string
  avatarUrl: string | null
  via: string | null
  reconnectPath: string | null
}

export interface AdAccountRow extends Verdict { id: string; name: string }

export interface BrandConnections {
  id: string
  name: string
  color: string
  health: Health
  accounts: AccountRow[]
  adAccounts: AdAccountRow[]
  notionLinked: boolean
}

export interface SystemRow { label: string; health: Health; note: string }

const VIA: Record<string, string> = { zernio: 'Zernio', instagram: 'login de Instagram' }

/** Todo lo conectado, con su semáforo. RLS: solo lo del equipo. */
export async function loadConnections(now: number): Promise<{ brands: BrandConnections[]; system: SystemRow[] }> {
  const supabase = await createClient()
  const [{ data: brands }, { data: accounts }, { data: ads }, { data: beat }, { data: telegram }] = await Promise.all([
    supabase.from('brands').select('id, name, color, notion_calendar_id').order('name'),
    supabase.from('social_accounts').select('id, brand_id, network, display_name, avatar_url, status, meta, scopes, token_expires_at, stats_synced_at, stats_error, comments_error').order('network'),
    supabase.from('ad_accounts').select('id, brand_id, name, status, token_expires_at, last_synced_at, last_error').order('name'),
    supabase.from('worker_heartbeat').select('last_tick_at').maybeSingle(),
    supabase.rpc('telegram_configured'),
  ])
  const withPics = accounts ? await withAvatars(accounts) : []

  const result = (brands ?? []).map((b): BrandConnections => {
    const rows = withPics.filter((a) => a.brand_id === b.id).map((a): AccountRow => {
      const m = a.meta && typeof a.meta === 'object' ? (a.meta as Record<string, unknown>) : {}
      const via = a.network === 'tiktok' ? VIA[String(m.via)] ?? null : a.network === 'instagram' ? (m.login === 'instagram' ? VIA.instagram : 'Meta') : a.network === 'facebook' ? 'Meta' : a.network === 'linkedin' ? 'LinkedIn' : null
      return { id: a.id, network: a.network, name: a.display_name, avatarUrl: a.avatar_url, via, reconnectPath: reconnectPath(a.network, a.meta, b.id), ...accountHealth(a, now) }
    })
    const adRows = (ads ?? []).filter((a) => a.brand_id === b.id).map((a): AdAccountRow => ({ id: a.id, name: a.name, ...adAccountHealth(a, now) }))
    return {
      id: b.id,
      name: b.name,
      color: b.color,
      health: worst([...rows, ...adRows].map((r) => r.health)),
      accounts: rows,
      adAccounts: adRows,
      notionLinked: Boolean(b.notion_calendar_id),
    }
  })

  const worker = workerHealth(beat?.last_tick_at ?? null, now)
  const configured = (ok: boolean, yes: string, no: string): Pick<SystemRow, 'health' | 'note'> => ({ health: ok ? 'ok' : 'warn', note: ok ? yes : no })
  const system: SystemRow[] = [
    { label: 'Worker', health: worker.health, note: worker.note ?? '' },
    { label: 'Telegram', ...configured(telegram === true, 'Configurado: avisos, reporte semanal y aviso de caída.', 'Sin configurar: no llegan avisos ni el reporte semanal.') },
    { label: 'Claude', ...configured(Boolean(process.env.ANTHROPIC_API_KEY), 'Configurado: "Sugerir con IA" funciona.', 'Sin llave: "Sugerir con IA" no funciona.') },
    { label: 'Notion', ...configured(Boolean(notionToken()), 'Configurado: se pueden traer piezas del calendario.', 'Sin configurar: no se pueden traer piezas.') },
    { label: 'Zernio (TikTok)', ...configured(zernioEnabled(), 'Configurado.', 'Sin configurar: no se puede conectar TikTok.') },
    { label: 'App de LinkedIn', ...configured(linkedInEnabled(), 'Configurada.', 'Sin configurar: no se puede conectar LinkedIn.') },
  ]
  return { brands: result, system }
}

/** Cuántas conexiones necesitan atención (para el aviso de Hoy). */
export async function connectionsNeedingAttention(now: number): Promise<number> {
  const { brands, system } = await loadConnections(now)
  const rows = [...brands.flatMap((b) => [...b.accounts, ...b.adAccounts]), ...system.filter((s) => s.label === 'Worker')]
  return rows.filter((r) => r.health !== 'ok').length
}
