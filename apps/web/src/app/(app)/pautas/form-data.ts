import 'server-only'
import { loadBrands } from '@/lib/posts/queries'
import { clientBalances } from '@/lib/pautas/calc'
import { loadCampaignChoices, loadPautas } from '@/lib/pautas/queries'

/** Marcas, saldos (sin la pauta que se edita) y campañas para el formulario. */
export async function formData(excludeId: string | null) {
  const [brands, pautas, choices] = await Promise.all([loadBrands(), loadPautas(), loadCampaignChoices()])
  const balances = Object.fromEntries([...clientBalances(pautas.filter((p) => p.id !== excludeId))].filter(([k]) => !k.startsWith('legacy:')))
  return { brands: brands.map((b) => ({ id: b.id, name: b.name, internal: b.name === 'Freeleads' })), balances, choices }
}
