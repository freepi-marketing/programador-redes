import { notFound } from 'next/navigation'
import { BrandDot, PageHeader } from '@/components/ui'
import { loadRuleContext } from '../load'
import { RuleForm } from '../rule-form'

export default async function NewRulePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { brand, brandNetworks, posts } = await loadRuleContext(id)
  if (!brand) notFound()
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: `/brands/${id}#respuestas`, label: brand.name }}
        accent={brand.color}
        title={<><BrandDot color={brand.color} size="md" />Nueva regla</>}
        subtitle="Respuesta automática a comentarios"
      />
      <RuleForm brandId={id} rule={null} brandNetworks={brandNetworks} posts={posts} />
    </div>
  )
}
