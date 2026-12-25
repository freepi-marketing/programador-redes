import { notFound, redirect } from 'next/navigation'
import { Card, PageHeader } from '@/components/ui'
import { requireRole } from '@/lib/auth/server-role'
import { loadCampaignOptions } from '@/lib/planning/queries'
import { loadLibrary, loadPost, postNeedsApproval, tiktokOptionsOf, collaboratorsOf, coverMediaIds, coverOf, storyAssistOf } from '@/lib/posts/queries'
import { notionContext } from '@/lib/notion/mapping'
import { isEditable } from '@/lib/posts/status'
import { utcToBrandLocal } from '@/lib/time'
import { PostEditor } from '../../post-editor'

export default async function EditPostPage({ params }: { params: Promise<{ postId: string }> }) {
  const role = await requireRole(['admin', 'community'])
  const { postId } = await params
  const bundle = await loadPost(postId)
  if (!bundle) notFound()
  if (!isEditable(bundle.targets)) redirect(`/posts/${postId}`)
  const [library, campaigns] = await Promise.all([loadLibrary(bundle.brand.id, coverMediaIds(bundle)), loadCampaignOptions(bundle.brand.id)])
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: `/posts/${postId}`, label: 'Volver' }} title="Editar publicación" subtitle={bundle.brand.name} />
      <Card className="flex flex-col overflow-hidden">
      <PostEditor
        brand={bundle.brand}
        accounts={bundle.accounts}
        library={library}
        campaigns={campaigns}
        canPublishDirectly={role === 'admin'}
        initial={{
          postId,
          caption: bundle.post.base_caption,
          scheduledLocal: bundle.post.scheduled_at ? utcToBrandLocal(bundle.post.scheduled_at, bundle.brand.timezone) : '',
          campaignId: bundle.post.campaign_id,
          mediaIds: bundle.mediaIds,
          targets: bundle.targets.map((t) => ({ accountId: t.social_account_id, format: t.format, captionOverride: t.caption_override ?? '' })),
          tiktok: tiktokOptionsOf(bundle),
          collaborators: collaboratorsOf(bundle),
          cover: coverOf(bundle),
          storyAssist: storyAssistOf(bundle),
          notion: notionContext(bundle.post),
          needsApproval: await postNeedsApproval(postId),
        }}
      />
      </Card>
    </div>
  )
}
