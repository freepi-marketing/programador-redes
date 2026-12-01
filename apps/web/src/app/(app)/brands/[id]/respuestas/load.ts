import 'server-only'
import { RULE_NETWORKS, type RuleNetwork } from '@/lib/comments/rules'
import { createClient } from '@/lib/supabase/server'

const POSTS_SHOWN = 30
const dateShort = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' })

/** Lo que necesita el editor de reglas: la marca, sus redes con comentarios y sus publicaciones recientes. */
export async function loadRuleContext(brandId: string) {
  const supabase = await createClient()
  const [{ data: brand }, { data: accounts }, { data: posts }] = await Promise.all([
    supabase.from('brands').select('id, name, color').eq('id', brandId).maybeSingle(),
    supabase.from('social_accounts').select('network').eq('brand_id', brandId),
    supabase.from('comment_posts').select('social_account_id, external_post_id, caption, is_ad, published_at')
      .eq('brand_id', brandId).order('published_at', { ascending: false }).limit(POSTS_SHOWN),
  ])
  const brandNetworks = RULE_NETWORKS.filter((n) => (accounts ?? []).some((a) => a.network === n)) as RuleNetwork[]
  return {
    supabase,
    brand,
    brandNetworks,
    posts: (posts ?? []).map((p) => {
      const first = p.caption.split('\n').find((l) => l.trim())?.trim() ?? ''
      const text = first ? ([...first].length > 45 ? `${[...first].slice(0, 44).join('')}…` : first) : 'Sin texto'
      return {
        key: `${p.social_account_id}|${p.external_post_id}`,
        label: `${text}${p.is_ad ? ' · anuncio' : ''} · ${dateShort.format(new Date(p.published_at))}`,
      }
    }),
  }
}
