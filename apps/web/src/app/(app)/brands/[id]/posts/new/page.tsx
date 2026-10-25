import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadAccounts, loadBrand, loadLibrary } from '@/lib/posts/queries'
import { PostEditor } from '../../../../posts/post-editor'

export default async function NewPostPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ dia?: string }> }) {
  const { id } = await params
  const { dia } = await searchParams
  const brand = await loadBrand(id)
  if (!brand) notFound()
  const [accounts, library] = await Promise.all([loadAccounts(id), loadLibrary(id)])
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link href={`/brands/${id}`} className="text-sm text-gray-500">← {brand.name}</Link>
        <h1 className="text-xl font-semibold">Nueva publicación</h1>
      </div>
      <PostEditor
        brand={brand}
        accounts={accounts}
        library={library}
        initial={{ postId: null, caption: '', scheduledLocal: dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? `${dia}T10:00` : '', mediaIds: [], targets: [] }}
      />
    </div>
  )
}
