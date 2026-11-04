import { fromMinorUnits, type MetaCampaignDetails } from '@programador/publishers'
import { dayKeyInTz } from '@/lib/time'

const DAY_MS = 86_400_000
const TEAM_TZ = 'America/Mexico_City'

export interface FromMeta {
  name: string
  startsOn: string | null
  endsOn: string | null
  /** Total de la campaña: el presupuesto de por vida, o el diario por los días si tiene fin. */
  budget: number | null
  /** Presupuesto diario en Meta, como referencia. */
  daily: number | null
  spend: number | null
}

/** Días en la zona de la cuenta. Un fin a medianoche (00:00) es el día anterior. */
export function pautaFromMeta(d: MetaCampaignDetails, currency: string, tz: string | null): FromMeta {
  const zone = tz || TEAM_TZ
  const startsOn = d.startTime ? dayKeyInTz(new Date(d.startTime).toISOString(), zone) : null
  const endsOn = d.stopTime ? dayKeyInTz(new Date(Date.parse(d.stopTime) - 1000).toISOString(), zone) : null
  let budget = fromMinorUnits(d.lifetimeBudget, currency)
  const daily = fromMinorUnits(d.dailyBudget, currency)
  if (budget === null && daily !== null && startsOn && endsOn) {
    const days = Math.round((Date.parse(`${endsOn}T00:00:00Z`) - Date.parse(`${startsOn}T00:00:00Z`)) / DAY_MS) + 1
    budget = Math.round(daily * days * 100) / 100
  }
  return { name: d.name, startsOn, endsOn: endsOn && startsOn && endsOn < startsOn ? startsOn : endsOn, budget, daily, spend: d.spend }
}

// Abreviaturas que se usan en los nombres de campaña además del nombre de la marca.
const ALIASES: Record<string, string[]> = { Freeby: ['FBY'] }

/** Marca por el nombre de la campaña ("SEAL - VISAS", "FBY - CAMP"), entre las marcas de su cuenta. Si no hay pista clara, null. */
export function guessBrand(campaignName: string, brands: { id: string; name: string }[], accountBrandIds: string[]): string | null {
  const pool = accountBrandIds.length ? brands.filter((b) => accountBrandIds.includes(b.id)) : brands
  const words = new Set(campaignName.toUpperCase().split(/[^A-Z0-9ÁÉÍÓÚÑ]+/).filter(Boolean))
  const hits = pool.filter((b) => [b.name.split(/\s+/)[0]!, ...(ALIASES[b.name] ?? [])].some((k) => words.has(k.toUpperCase())))
  if (hits.length === 1) return hits[0]!.id
  return pool.length === 1 ? pool[0]!.id : null
}
