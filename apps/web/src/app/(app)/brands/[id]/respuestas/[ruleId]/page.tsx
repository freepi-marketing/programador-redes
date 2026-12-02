import { notFound } from 'next/navigation'
import { BrandDot, PageHeader } from '@/components/ui'
import { normalizeDmButtons, type RuleOrigin } from '@/lib/comments/rules'
import { loadRuleContext } from '../load'
import { RuleForm } from '../rule-form'

export default async function EditRulePage({ params }: { params: Promise<{ id: string; ruleId: string }> }) {
  const { id, ruleId } = await params
  const { supabase, brand, brandNetworks, posts } = await loadRuleContext(id)
  if (!brand) notFound()
  const { data: rule } = await supabase.from('comment_rules')
    .select('id, name, keywords, replies, networks, origin, post_keys, max_length, dm_enabled, dm_text, dm_buttons')
    .eq('id', ruleId).eq('brand_id', id).maybeSingle()
  if (!rule) notFound()
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: `/brands/${id}#respuestas`, label: brand.name }}
        accent={brand.color}
        title={<><BrandDot color={brand.color} size="md" />Editar regla</>}
        subtitle={rule.name}
      />
      <RuleForm
        brandId={id}
        rule={{ ...rule, origin: rule.origin as RuleOrigin, dm_buttons: normalizeDmButtons(rule.dm_buttons) }}
        brandNetworks={brandNetworks}
        posts={posts}
      />
    </div>
  )
}
