import { notFound } from 'next/navigation'
import { ExternalLink } from 'lucide-react'
import { readStoryAssist, STORY_STICKER_LABEL } from '@programador/publishers/rules'
import { Badge, BrandDot, Card, Notice, PageHeader, StatusBadge, Tag } from '@/components/ui'
import { requireRole } from '@/lib/auth/server-role'
import { notionContext } from '@/lib/notion/mapping'
import { FORMAT_LABEL, NETWORK_LABEL } from '@/lib/posts/formats'
import { loadLibrary, loadPost } from '@/lib/posts/queries'
import { isEditable } from '@/lib/posts/status'
import { loadTargetStats } from '@/lib/stats/queries'
import { utcToBrandLocal } from '@/lib/time'
import { CopyLink } from '../copy-link'
import { NotionPiece } from '../notion-piece'
import { PostActions, TargetActions } from './post-actions'
import { TargetStats } from './target-stats'

export default async function PostPage({ params }: { params: Promise<{ postId: string }> }) {
  const role = await requireRole(['admin', 'community'])
  const isAdmin = role === 'admin'
  const { postId } = await params
  const bundle = await loadPost(postId)
  if (!bundle) notFound()
  const { post, brand, targets, accounts } = bundle
  const [library, targetStats] = await Promise.all([loadLibrary(brand.id, bundle.mediaIds), loadTargetStats(targets)])
  const now = Date.now()
  const media = bundle.mediaIds.map((id) => library.find((m) => m.id === id)).filter((m) => m !== undefined)
  const accountById = new Map(accounts.map((a) => [a.id, a]))
  const statuses = targets.map((t) => t.status)
  const editable = isEditable(targets)
  const notion = notionContext(post)
  const inTrash = post.deleted_at !== null

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: '/calendar', label: 'Calendario' }}
        title={<><BrandDot color={brand.color} size="md" />{brand.name}{post.source === 'claude' && <Badge tone="info">Claude</Badge>}</>}
        subtitle={
          post.scheduled_at
            ? <span className="font-mono">{utcToBrandLocal(post.scheduled_at, brand.timezone).replace('T', ' ')} · {brand.timezone}</span>
            : 'Sin fecha'
        }
      />

      {inTrash && <Notice>En la papelera desde el {utcToBrandLocal(post.deleted_at!, brand.timezone).slice(0, 10)}. Se borra sola a los 30 días.</Notice>}

      {notion && <NotionPiece notion={notion} />}

      <PostActions
        postId={postId}
        canEdit={!inTrash && editable}
        canApprove={isAdmin && !inTrash && statuses.includes('pending_approval')}
        canUnschedule={!inTrash && editable && statuses.some((s) => s === 'scheduled' || s === 'pending_approval' || s === 'paused')}
        canTrash={!inTrash && !statuses.some((s) => s === 'published' || s === 'publishing' || s === 'removing' || s === 'needs_review')}
        inTrash={inTrash}
      />

      <section className="space-y-2">
        <h2 className="text-section text-fg">Redes</h2>
        <ul className="space-y-2">
          {targets.map((t) => {
            const account = accountById.get(t.social_account_id)
            const stats = targetStats.get(t.id)
            const assist = t.format === 'story' ? readStoryAssist((t.options ?? {}) as Record<string, unknown>) : null
            return (
              <li key={t.id}>
                <Card className="space-y-2 px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-group text-fg">{account?.display_name}</span>
                    <span className="text-meta text-muted">{account ? NETWORK_LABEL[account.network] : ''}</span>
                    <Tag>{FORMAT_LABEL[t.format]}</Tag>
                    {assist && <Badge tone="info">Asistida por Telegram</Badge>}
                    <StatusBadge status={t.status} />
                    {t.permalink && (
                      <span className="ml-auto inline-flex items-center gap-3">
                        <CopyLink url={t.permalink} />
                        <a href={t.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-control text-info-text hover:underline">
                          Ver publicación<ExternalLink className="size-3.5" aria-hidden />
                        </a>
                      </span>
                    )}
                  </div>
                  {assist && (
                    <div className="rounded-[12px] border border-line bg-bg px-3 py-2 text-meta text-fg-2">
                      <p><span className="font-medium text-fg">Sticker:</span> {STORY_STICKER_LABEL[assist.sticker]}</p>
                      {assist.linkUrl && <p className="truncate"><span className="font-medium text-fg">Enlace:</span> {assist.linkUrl}</p>}
                      {assist.note && <p><span className="font-medium text-fg">Nota:</span> {assist.note}</p>}
                    </div>
                  )}
                  {t.caption_override && <p className="whitespace-pre-wrap text-body text-fg-2"><span className="eyebrow mr-1">Texto propio</span>{t.caption_override}</p>}
                  {t.last_error && <p className="text-body text-danger-text">{t.last_error}</p>}
                  <TargetActions
                    postId={postId}
                    targetId={t.id}
                    status={t.status}
                    networkLabel={account ? NETWORK_LABEL[account.network] : 'la red'}
                    permalink={t.permalink}
                    // Igual que account_removal_mode (migración 20261203000001).
                    removable={Boolean(t.external_id) && (account?.network === 'facebook' || account?.network === 'linkedin' || (account?.network === 'instagram' && account.login !== 'instagram'))}
                  />
                  {stats && <TargetStats stats={stats} now={now} />}
                </Card>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-section text-fg">Texto</h2>
        <Card className="whitespace-pre-wrap p-3 text-body text-fg">{post.base_caption || <span className="text-muted">Sin texto</span>}</Card>
      </section>

      {media.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-section text-fg">Archivos</h2>
          <ol className="flex flex-wrap gap-2">
            {media.map((m, i) => (
              <li key={m.id} className="w-28 space-y-1">
                <div className="aspect-square overflow-hidden rounded-chip border border-line bg-line">
                  {m.thumbUrl && <img src={m.thumbUrl} alt="" className="size-full object-cover" />}
                </div>
                <span className="text-meta text-muted">{i + 1}. {m.kind === 'video' ? 'Video' : 'Imagen'}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
