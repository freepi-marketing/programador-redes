/** Una pauta con su costo real (vista pauta_costs). */
export interface Pauta {
  id: string
  brandId: string | null
  /** Marca, o el cliente viejo de las importadas sin marca. */
  client: string
  color: string | null
  name: string
  platform: 'meta' | 'google'
  internal: boolean
  price: number
  commissionPct: number | null
  budget: number | null
  startsOn: string | null
  endsOn: string | null
  manualCost: number | null
  cancelled: boolean
  paid: boolean
  paidOn: string | null
  imported: boolean
  cost: number | null
  currency: string
  campaigns: number
  running: boolean | null
  createdAt: string
}

export type PautaStatus = 'cancelada' | 'sin_fecha' | 'por_activar' | 'activa' | 'pausada' | 'concluida'

export const STATUS_LABEL: Record<PautaStatus, string> = {
  cancelada: 'Cancelada', sin_fecha: 'Sin fecha', por_activar: 'Por activar', activa: 'Activa', pausada: 'Pausada', concluida: 'Concluida',
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Por fechas; sin fin y con campañas de Meta ligadas, si ninguna corre está pausada. */
export function pautaStatus(p: Pick<Pauta, 'cancelled' | 'startsOn' | 'endsOn' | 'campaigns' | 'running'>, today: string): PautaStatus {
  if (p.cancelled) return 'cancelada'
  if (!p.startsOn) return 'sin_fecha'
  if (p.startsOn > today) return 'por_activar'
  if (p.endsOn && p.endsOn < today) return 'concluida'
  if (!p.endsOn && p.campaigns > 0 && p.running === false) return 'pausada'
  return 'activa'
}

/**
 * Lo que le queda a Freepi: precio − presupuesto. Lo que sobra o se pasa del presupuesto va al saldo del cliente
 * (precio = comisión + costo + saldo, como en la hoja). Sin presupuesto, precio − costo. Las internas no tienen.
 */
export function commission(p: Pick<Pauta, 'internal' | 'cancelled' | 'price' | 'cost' | 'budget'>): number | null {
  if (p.internal || p.cancelled) return null
  if (p.budget !== null) return round2(p.price - p.budget)
  return p.cost === null ? null : round2(p.price - p.cost)
}

/** Lo que sobró (+) o se pasó (−) contra el presupuesto: se arrastra al saldo del cliente. */
export function pautaBalance(p: Pick<Pauta, 'internal' | 'cancelled' | 'budget' | 'cost'>): number {
  if (p.internal || p.cancelled || p.budget === null || p.cost === null) return 0
  return round2(p.budget - p.cost)
}

const clientKey = (p: Pick<Pauta, 'brandId' | 'client'>) => p.brandId ?? `legacy:${p.client}`

/** Saldo de cada cliente: la suma de los saldos de sus pautas. */
export function clientBalances(pautas: Pauta[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const p of pautas) out.set(clientKey(p), round2((out.get(clientKey(p)) ?? 0) + pautaBalance(p)))
  return out
}

/** Saldo de cada pauta y el acumulado del cliente al cerrarla, en orden de inicio (como la hoja). */
export function runningBalances(pautas: Pauta[]): Map<string, number> {
  const ordered = [...pautas].sort((a, b) => (a.startsOn ?? '9999').localeCompare(b.startsOn ?? '9999') || a.createdAt.localeCompare(b.createdAt))
  const acc = new Map<string, number>()
  const out = new Map<string, number>()
  for (const p of ordered) {
    const total = round2((acc.get(clientKey(p)) ?? 0) + pautaBalance(p))
    acc.set(clientKey(p), total)
    out.set(p.id, total)
  }
  return out
}

/** Presupuesto sugerido: precio menos la comisión objetivo, más el saldo a favor (o menos lo que se pasó). */
export function suggestedBudget(price: number, pct: number | null, balance: number): number {
  return round2(price * (1 - (pct ?? 0) / 100) + balance)
}

export interface Totals { count: number; charged: number; cost: number; commission: number; internal: number; unpaid: number }

export function totals(pautas: Pauta[]): Totals {
  const live = pautas.filter((p) => !p.cancelled)
  const clients = live.filter((p) => !p.internal)
  const sum = (list: Pauta[], f: (p: Pauta) => number | null) => round2(list.reduce((t, p) => t + (f(p) ?? 0), 0))
  return {
    count: live.length,
    charged: sum(clients, (p) => p.price),
    cost: sum(live, (p) => p.cost),
    commission: sum(clients, commission),
    internal: sum(live.filter((p) => p.internal), (p) => p.cost),
    // Las importadas no cuentan: en el Excel esa casilla casi nunca se marcaba.
    unpaid: sum(clients.filter((p) => !p.paid && !p.imported), (p) => p.price),
  }
}

/** Pautas que tocan el periodo [from, to] (por inicio); sin canceladas. */
export function inPeriod(pautas: Pauta[], from: string, to: string): Pauta[] {
  return pautas.filter((p) => !p.cancelled && p.startsOn && p.startsOn >= from && p.startsOn <= to)
}

const cell = (v: string | number | null) => {
  const s = v === null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** CSV del reporte: una fila por pauta; Excel lo abre con acentos gracias al BOM. */
export function reportCsv(pautas: Pauta[]): string {
  const head = ['Tipo', 'Pauta', 'Cliente', 'Plataforma', 'Inicio', 'Fin', 'Precio', 'Presupuesto', 'Costo', 'Comisión', 'Saldo de la pauta', 'Pagada']
  const rows = pautas.map((p) => [
    p.internal ? 'Interna' : 'Cliente', p.name, p.client, p.platform === 'meta' ? 'Meta' : 'Google', p.startsOn, p.endsOn,
    p.price, p.budget, p.cost, commission(p), p.internal ? null : pautaBalance(p), p.internal ? null : p.paid ? 'Sí' : 'No',
  ])
  return '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')
}

/** Por defecto el trimestre en curso. */
export function defaultPeriod(today: string): { from: string; to: string } {
  const year = Number(today.slice(0, 4))
  const q = Math.floor((Number(today.slice(5, 7)) - 1) / 3)
  const end = new Date(Date.UTC(year, q * 3 + 3, 0)).toISOString().slice(0, 10)
  return { from: `${year}-${String(q * 3 + 1).padStart(2, '0')}-01`, to: end }
}
