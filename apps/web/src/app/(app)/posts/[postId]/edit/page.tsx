import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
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
      <div className="flex items-center gap-3">
        <Link href={`/posts/${postId}`} className="text-sm text-gray-500">← Volver</Link>
        <h1 className="text-xl font-semibold">Editar publicación · {bundle.brand.name}</h1>
      </div>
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
    </div>
  )
}
