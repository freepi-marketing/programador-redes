import Link from 'next/link'
import { notFound } from 'next/navigation'
import { FORMAT_LABEL, NETWORK_LABEL } from '@/lib/posts/formats'
import { loadLibrary, loadPost } from '@/lib/posts/queries'
import { isEditable, STATUS_CLASS, STATUS_LABEL } from '@/lib/posts/status'
import { utcToBrandLocal } from '@/lib/time'
import { PostActions, TargetActions } from './post-actions'

export default async function PostPage({ params }: { params: Promise<{ postId: string }> }) {
  const { postId } = await params
  const bundle = await loadPost(postId)
  if (!bundle) notFound()
  const { post, brand, targets, accounts } = bundle
  const library = await loadLibrary(brand.id, bundle.mediaIds)
  const media = bundle.mediaIds.map((id) => library.find((m) => m.id === id)).filter((m) => m !== undefined)
  const accountById = new Map(accounts.map((a) => [a.id, a]))
  const statuses = targets.map((t) => t.status)
  const editable = isEditable(targets)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/calendar" className="text-sm text-gray-500">← Calendario</Link>
        <span className="h-4 w-4 rounded-full" style={{ backgroundColor: brand.color }} />
        <h1 className="text-xl font-semibold">{brand.name}</h1>
        {post.source === 'claude' && <span className="rounded bg-violet-100 px-2 py-0.5 text-xs text-violet-900">Claude</span>}
        <span className="text-sm text-gray-500">
          {post.scheduled_at ? `${utcToBrandLocal(post.scheduled_at, brand.timezone).replace('T', ' ')} (${brand.timezone})` : 'Sin fecha'}
        </span>
      </div>

      <PostActions
        postId={postId}
        canEdit={editable}
        canApprove={statuses.includes('pending_approval')}
        canUnschedule={editable && statuses.some((s) => s === 'scheduled' || s === 'pending_approval' || s === 'paused')}
        canDelete={statuses.every((s) => s === 'draft' || s === 'failed' || s === 'expired')}
      />

      <section className="space-y-2">
        <h2 className="font-medium">Redes</h2>
        <ul className="divide-y rounded-lg border">
          {targets.map((t) => {
            const account = accountById.get(t.social_account_id)
            return (
              <li key={t.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-medium">{account?.display_name}</span>
                  <span className="text-sm text-gray-500">{account ? NETWORK_LABEL[account.network] : ''} · {FORMAT_LABEL[t.format]}</span>
                  <span className={`rounded px-2 py-0.5 text-xs ${STATUS_CLASS[t.status]}`}>{STATUS_LABEL[t.status]}</span>
                  {t.permalink && <a href={t.permalink} target="_blank" rel="noreferrer" className="text-sm underline">Ver publicación</a>}
                </div>
                {t.caption_override && <p className="whitespace-pre-wrap text-sm text-gray-600">Texto propio: {t.caption_override}</p>}
                {t.last_error && <p className="text-sm text-red-600">{t.last_error}</p>}
                <TargetActions postId={postId} targetId={t.id} status={t.status} />
              </li>
            )
          })}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Texto</h2>
        <p className="whitespace-pre-wrap rounded-lg border p-3 text-sm">{post.base_caption || <span className="text-gray-400">Sin texto</span>}</p>
      </section>

      {media.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Archivos</h2>
          <ol className="flex flex-wrap gap-2">
            {media.map((m, i) => (
              <li key={m.id} className="w-28 text-xs">
                <div className="aspect-square overflow-hidden rounded-md border bg-gray-100">
                  {m.thumbUrl && <img src={m.thumbUrl} alt="" className="h-full w-full object-cover" />}
                </div>
                <span>{i + 1}. {m.kind === 'video' ? 'Video' : 'Imagen'}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
