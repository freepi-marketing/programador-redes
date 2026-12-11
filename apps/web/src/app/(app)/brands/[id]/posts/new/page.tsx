import { notFound } from 'next/navigation'
import { Card, PageHeader } from '@/components/ui'
import { requireRole } from '@/lib/auth/server-role'
import { loadCampaignOptions } from '@/lib/planning/queries'
import { loadAccounts, loadBrand, loadLibrary } from '@/lib/posts/queries'
import { PostEditor } from '../../../../posts/post-editor'

export default async function NewPostPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ dia?: string }> }) {
  const role = await requireRole(['admin', 'community'])
  const { id } = await params
  const { dia } = await searchParams
  const brand = await loadBrand(id)
  if (!brand) notFound()
  const [accounts, library, campaigns] = await Promise.all([loadAccounts(id), loadLibrary(id), loadCampaignOptions(id)])
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: `/brands/${id}`, label: brand.name }} title="Nueva publicación" subtitle={brand.name} />
      <Card className="flex flex-col overflow-hidden">
      <PostEditor
        brand={brand}
        accounts={accounts}
        library={library}
        campaigns={campaigns}
        canPublishDirectly={role === 'admin'}
        initial={{ postId: null, caption: '', scheduledLocal: dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? `${dia}T10:00` : '', campaignId: null, mediaIds: [], targets: [] }}
      />
      </Card>
    </div>
  )
}
