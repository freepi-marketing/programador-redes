import type { Tone } from '@/lib/ui/tone'

export type ActivityKind = 'junta' | 'grabacion' | 'tarea'
export type Recurrence = 'none' | 'daily' | 'weekly' | 'biweekly' | 'monthly'
export type CampaignStatus = 'planned' | 'active' | 'finished'
export type AdObjective = 'awareness' | 'traffic' | 'engagement' | 'leads' | 'sales'
export type AdBudgetType = 'daily' | 'total'
export type AdStatus = 'planned' | 'in_review' | 'active' | 'paused' | 'finished'

export const ACTIVITY_KINDS: ActivityKind[] = ['junta', 'grabacion', 'tarea']
export const ACTIVITY_KIND_LABEL: Record<ActivityKind, string> = { junta: 'Junta', grabacion: 'Grabación', tarea: 'Tarea' }

export const RECURRENCES: Recurrence[] = ['none', 'daily', 'weekly', 'biweekly', 'monthly']
export const RECURRENCE_LABEL: Record<Recurrence, string> = {
  none: 'No se repite',
  daily: 'Diario',
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
}

export const CAMPAIGN_STATUSES: CampaignStatus[] = ['planned', 'active', 'finished']
export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = { planned: 'Planeada', active: 'Activa', finished: 'Terminada' }
export const CAMPAIGN_STATUS_TONE: Record<CampaignStatus, Tone> = { planned: 'neutral', active: 'success', finished: 'info' }

export const AD_OBJECTIVES: AdObjective[] = ['awareness', 'traffic', 'engagement', 'leads', 'sales']
export const AD_OBJECTIVE_LABEL: Record<AdObjective, string> = {
  awareness: 'Reconocimiento',
  traffic: 'Tráfico',
  engagement: 'Interacción',
  leads: 'Clientes potenciales',
  sales: 'Ventas',
}
export const AD_BUDGET_LABEL: Record<AdBudgetType, string> = { daily: 'Diario', total: 'Total' }
export const AD_STATUSES: AdStatus[] = ['planned', 'in_review', 'active', 'paused', 'finished']
export const AD_STATUS_LABEL: Record<AdStatus, string> = {
  planned: 'Planeado',
  in_review: 'En revisión',
  active: 'Activo',
  paused: 'Pausado',
  finished: 'Terminado',
}
export const AD_STATUS_TONE: Record<AdStatus, Tone> = { planned: 'neutral', in_review: 'active', active: 'success', paused: 'neutral', finished: 'info' }

/** Colores que ofrece la planeación ("Auto" = el de la marca). */
export const PLANNING_COLORS = ['#F04DA1', '#FFCA3D', '#0057AD', '#5FAE4F', '#8B5CF6', '#14B8A6']
/** Color de lo que no tiene marca ni color propio. */
export const NEUTRAL_COLOR = '#9E9EAC'

export type Layer = 'pub' | 'act' | 'camp' | 'ads'
export const LAYERS: Layer[] = ['pub', 'act', 'camp', 'ads']
export const LAYER_LABEL: Record<Layer, string> = { pub: 'Publicaciones', act: 'Actividades', camp: 'Campañas', ads: 'Anuncios' }

/** Capas visibles a partir del parámetro `capas`; vacío o inválido = todas. */
export function parseLayers(value: string | undefined): Layer[] {
  const picked = (value ?? '').split(',').filter((l): l is Layer => (LAYERS as string[]).includes(l))
  return picked.length ? LAYERS.filter((l) => picked.includes(l)) : [...LAYERS]
}

/** Valor del parámetro `capas` al prender o apagar una capa (siempre queda al menos una). */
export function toggleLayer(current: Layer[], layer: Layer): string {
  const next = current.includes(layer) ? current.filter((l) => l !== layer) : [...current, layer]
  return LAYERS.filter((l) => (next.length ? next : current).includes(l)).join(',')
}

export function mxn(amount: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 }).format(amount)
}
