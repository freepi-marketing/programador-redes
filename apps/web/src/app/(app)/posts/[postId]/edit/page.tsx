import { notFound, redirect } from 'next/navigation'
import { Card, PageHeader } from '@/components/ui'
import { loadLibrary, loadPost } from '@/lib/posts/queries'
import { isEditable } from '@/lib/posts/status'
import { utcToBrandLocal } from '@/lib/time'
import { PostEditor } from '../../post-editor'

export default async function EditPostPage({ params }: { params: Promise<{ postId: string }> }) {
  const { postId } = await params
  const bundle = await loadPost(postId)
  if (!bundle) notFound()
  if (!isEditable(bundle.targets)) redirect(`/posts/${postId}`)
  const library = await loadLibrary(bundle.brand.id, bundle.mediaIds)
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: `/posts/${postId}`, label: 'Volver' }} title="Editar publicación" subtitle={bundle.brand.name} />
      <Card className="flex flex-col overflow-hidden">
      <PostEditor
        brand={bundle.brand}
        accounts={bundle.accounts}
        library={library}
        initial={{
          postId,
          caption: bundle.post.base_caption,
          scheduledLocal: bundle.post.scheduled_at ? utcToBrandLocal(bundle.post.scheduled_at, bundle.brand.timezone) : '',
          mediaIds: bundle.mediaIds,
          targets: bundle.targets.map((t) => ({ accountId: t.social_account_id, format: t.format, captionOverride: t.caption_override ?? '' })),
        }}
      />
      </Card>
    </div>
  )
}
