import { ExternalLink } from 'lucide-react'
import { COMMENT_TEXT_LIMIT } from '@programador/publishers/rules'
import { cn } from '@/lib/ui/cn'
import { Badge, BrandDot, ButtonLink, Card, EmptyState, Notice, PageHeader, Segmented } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { countNewComments, loadInbox, type InboxAccount } from '@/lib/comments/queries'
import { autoStateLabel, dmStateLabel } from '@/lib/comments/rules'
import { authorLabel, ORIGIN_FILTERS, parseOriginFilter, parseStatusFilter, STATUS_FILTERS, type CommentThread, type InboxComment } from '@/lib/comments/threads'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { loadBrands } from '@/lib/posts/queries'
import { parseNetwork, safeHttpUrl, STATS_NETWORKS, timeAgo } from '@/lib/stats/summary'
import { PostThumb } from '../estadisticas/post-thumb'
import { CommentActions, type AutomationRuleOption } from './comment-actions'
import { InboxTabs } from './inbox-tabs'
import { MarkAllReadButton } from './mark-all-read-button'
import { countNewDmConversations } from '@/lib/messages/service'
import { createClient } from '@/lib/supabase/server'

type Params = { marca?: string; red?: string; estado?: string; origen?: string; errores?: string }

function Comment({ comment, network, rules, now }: { comment: InboxComment; network: InboxAccount['network']; rules: AutomationRuleOption[]; now: number }) {
  const limit = COMMENT_TEXT_LIMIT[network as keyof typeof COMMENT_TEXT_LIMIT] ?? null
  const auto = comment.isOwn ? null : autoStateLabel({ state: comment.autoState, ruleName: comment.autoRuleName, error: comment.autoError })
  const dm = comment.isOwn ? null : dmStateLabel({ state: comment.dmState, error: comment.dmError })
  // Una regla lo está respondiendo: responder a mano aquí daría una respuesta doble.
  const autoBusy = comment.autoState === 'queued' || comment.autoState === 'sending' || comment.dmState === 'queued' || comment.dmState === 'sending'
  const canReply = !comment.isOwn && limit !== null && !autoBusy
  const canAutomate = !comment.isOwn && !autoBusy && rules.length > 0
  const canModerate = network === 'instagram' || network === 'facebook'
  const author = authorLabel(comment.authorName, network)
  return (
    <div className="min-w-0 rounded-[18px] bg-surface-2 p-3">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-meta text-muted">
        <span className="font-medium text-fg">{author}</span>
        <time dateTime={comment.commentedAt} title={new Date(comment.commentedAt).toLocaleString('es-MX')}>{timeAgo(comment.commentedAt, now)}</time>
        {comment.isOwn && <Badge tone="info" size="xs">{comment.autoRuleId ? 'De la marca · automática' : 'De la marca'}</Badge>}
        {!comment.isOwn && comment.status === 'new' && <Badge tone="primary" size="xs">Nuevo</Badge>}
        {comment.status === 'answered' && comment.autoState !== 'sent' && <Badge tone="success" size="xs">Respondido</Badge>}
        {auto && <Badge tone={auto.tone} size="xs" className="whitespace-normal rounded-[10px] px-2 py-1 text-left leading-snug">{auto.text}</Badge>}
        {dm && <Badge tone={dm.tone} size="xs" className="whitespace-normal rounded-[10px] px-2 py-1 text-left leading-snug">{dm.text}</Badge>}
      </p>
      {/* Texto de terceros: siempre como texto. */}
      <p className="mt-1 whitespace-pre-wrap break-words text-body text-fg">{comment.text}</p>
      {(canReply || canModerate || canAutomate) && (
        <CommentActions
          commentId={comment.id}
          isOwn={comment.isOwn}
          isNew={comment.status === 'new'}
          answered={comment.status === 'answered'}
          canReply={canReply}
          canModerate={canModerate}
          canAutomate={canAutomate}
          limit={limit}
          author={author}
          networkLabel={NETWORK_LABEL[network]}
          commentText={comment.text}
          rules={rules}
        />
      )}
    </div>
  )
}

function Thread({ thread, account, post, brands, rules, now }: {
  thread: CommentThread
  account: InboxAccount
  post: { caption: string; permalink: string | null; thumbnailUrl: string | null; adName: string | null } | undefined
  brands: { id: string; name: string; color: string }[]
  rules: AutomationRuleOption[]
  now: number
}) {
  const permalink = safeHttpUrl(post?.permalink ?? null)
  return (
    <Card className="flex h-full flex-col rounded-[24px] p-4">
      <div className="flex items-start gap-3 border-b border-line pb-3">
        <PostThumb url={post?.thumbnailUrl ?? null} network={account.network} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-meta text-muted">
            <NetworkIcon network={account.network} className="size-3.5" />
            <span className="font-medium text-fg">{account.display_name}</span>
            {brands.map((b) => <span key={b.id} className="inline-flex items-center gap-1"><BrandDot color={b.color} />{b.name}</span>)}
          </p>
          {post?.adName && <p className="mt-1 flex min-w-0 items-center gap-1.5"><Badge tone="info" size="xs">Anuncio</Badge><span className="min-w-0 truncate text-meta text-fg-2">{post.adName}</span></p>}
          <p className="mt-0.5 line-clamp-2 break-words text-meta text-fg-2">{post?.caption || 'Publicación sin texto'}</p>
          {permalink && (
            <a href={permalink} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-meta text-primary-text hover:underline">
              <ExternalLink className="size-3" aria-hidden />Ver publicación
            </a>
          )}
        </div>
      </div>
      <div className="mt-3 space-y-2.5">
        <Comment comment={thread.root} network={account.network} rules={rules} now={now} />
        {thread.replies.length > 0 && (
          <div className="ml-2.5 space-y-2 border-l-2 border-line pl-2.5">
            {thread.replies.map((r) => <Comment key={r.id} comment={r} network={account.network} rules={rules} now={now} />)}
          </div>
        )}
      </div>
    </Card>
  )
}

import { requireRole } from '@/lib/auth/server-role'
export default async function InboxPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireRole(['admin', 'community'])
  const params = await searchParams
  const brands = await loadBrands()
  const brand = brands.find((b) => b.id === params.marca) ?? null
  const network = parseNetwork(params.red)
  const status = parseStatusFilter(params.estado)
  const origin = parseOriginFilter(params.origen)
  const onlyErrors = params.errores === '1'
  const now = Date.now()

  const href = (over: Partial<Params>) => {
    const values: Params = {
      marca: brand?.id,
      red: network ?? undefined,
      estado: status === 'nuevos' ? undefined : status,
      origen: origin === 'todos' ? undefined : origin,
      errores: onlyErrors ? '1' : undefined,
      ...over,
    }
    const query = new URLSearchParams(Object.entries(values).filter(([, v]) => v) as [string, string][]).toString()
    return query ? `/bandeja?${query}` : '/bandeja'
  }

  const supabase = await createClient()
  let issueQuery = supabase
    .from('post_comments')
    .select('id', { count: 'exact', head: true })
    .eq('is_own', false)
    .or('auto_state.in.(failed,verify),dm_state.in.(failed,verify)')
  if (brand) issueQuery = issueQuery.eq('brand_id', brand.id)

  let rulesQuery = supabase
    .from('comment_rules')
    .select('id, brand_id, name, replies, dm_enabled, dm_text, networks, enabled')
    .order('enabled', { ascending: false })
    .order('position')
    .order('created_at')
  if (brand) rulesQuery = rulesQuery.eq('brand_id', brand.id)

  const [inbox, unread, unreadDms, issueRes, rulesRes] = await Promise.all([
    loadInbox({ brandId: brand?.id ?? null, network, status, origin }),
    countNewComments(),
    countNewDmConversations(),
    issueQuery,
    rulesQuery,
  ])
  const allRules = rulesRes.data ?? []
  const rulesFor = (brandIds: string[], net: InboxAccount['network']): AutomationRuleOption[] => {
    const idSet = new Set(brandIds)
    return allRules.flatMap((r) => {
      if (!idSet.has(r.brand_id)) return []
      if (r.networks && !r.networks.includes(net)) return []
      const hasReply = (r.replies?.length ?? 0) > 0
      const hasDm = Boolean(r.dm_enabled && r.dm_text && net === 'instagram')
      if (!hasReply && !hasDm) return []
      return [{ id: r.id, name: r.name, hasReply, hasDm, enabled: r.enabled }]
    })
  }
  const autoIssues = issueRes.count ?? 0
  const lastSync = inbox.accounts.reduce<string | null>((latest, a) => (a.comments_synced_at && (!latest || a.comments_synced_at > latest) ? a.comments_synced_at : latest), null)
  const errors = [...inbox.firstByKey.values()].filter((a) => a.comments_error)
  const brandById = new Map(brands.map((b) => [b.id, b]))
  const hasIssue = (c: InboxComment) =>
    !c.isOwn && (c.autoState === 'failed' || c.autoState === 'verify' || c.dmState === 'failed' || c.dmState === 'verify')
  const visibleThreads = onlyErrors
    ? inbox.threads.filter((t) => hasIssue(t.root) || t.replies.some(hasIssue))
    : inbox.threads
  const scopeLabel = [brand?.name ?? 'todas las marcas', network ? NETWORK_LABEL[network] : null].filter(Boolean).join(' · ')

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bandeja"
        subtitle={`${unread} ${unread === 1 ? 'comentario nuevo' : 'comentarios nuevos'}${lastSync ? ` · revisada ${timeAgo(lastSync, now)}` : ''}`}
        actions={unread > 0 ? <MarkAllReadButton brandId={brand?.id ?? null} network={network} scopeLabel={scopeLabel} /> : undefined}
      />

      <div className="flex flex-wrap items-center gap-2">
        <InboxTabs active="comentarios" unreadComments={unread} unreadDms={unreadDms} />
      </div>

      {autoIssues > 0 && (
        <Notice tone="active">
          Hay {autoIssues} {autoIssues === 1 ? 'respuesta o DM automático que falló o pide revisión' : 'respuestas o DMs automáticos que fallaron o piden revisión'}.{' '}
          {onlyErrors ? (
            <a href={href({ errores: undefined })} className="font-medium underline">Quitar filtro de errores</a>
          ) : (
            <a href={href({ estado: 'todos', origen: 'automaticas', errores: '1' })} className="font-medium underline">Ver solo los errores</a>
          )}
        </Notice>
      )}

      {/* Primero lo que más se usa (nuevos o respondidos); todo en una franja que se desliza en el celular. */}
      <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">
        <Segmented items={STATUS_FILTERS.map((s) => ({ label: s.label, href: href({ estado: s.id === 'nuevos' ? undefined : s.id }), active: status === s.id }))} />
        <Segmented items={[
          { label: 'Todas', href: href({ red: undefined }), active: !network },
          ...STATS_NETWORKS.map((n) => ({ label: NETWORK_LABEL[n], href: href({ red: n }), active: network === n })),
        ]} />
        <Segmented items={ORIGIN_FILTERS.map((o) => ({ label: o.label, href: href({ origen: o.id === 'todos' ? undefined : o.id }), active: origin === o.id }))} />
        <span aria-hidden className="h-5 w-px shrink-0 bg-line" />
        <nav aria-label="Marca" className="flex shrink-0 gap-1.5">
          <ButtonLink href={href({ marca: undefined })} size="sm" variant="secondary" className={cn(!brand && 'border-pink/50 bg-primary-soft text-primary-text')}>Todas</ButtonLink>
          {brands.map((b) => (
            <ButtonLink key={b.id} href={href({ marca: b.id })} size="sm" variant="secondary" className={cn(brand?.id === b.id && 'border-pink/50 bg-primary-soft text-primary-text')}>
              <BrandDot color={b.color} />{b.name}
            </ButtonLink>
          ))}
        </nav>
      </div>

      {errors.length > 0 && (
        <details className="rounded-row border border-line bg-surface px-3 py-2 text-meta text-fg-2">
          <summary className="cursor-pointer">{errors.length === 1 ? 'Una cuenta no se pudo revisar' : `${errors.length} cuentas no se pudieron revisar`}</summary>
          <ul className="mt-1.5 space-y-1">
            {errors.map((a) => <li key={a.id} className="break-words"><span className="text-fg">{a.display_name}:</span> {a.comments_error}</li>)}
          </ul>
        </details>
      )}

      {!inbox.accounts.length ? (
        <EmptyState title="No hay cuentas conectadas con este filtro" body="Conecta una cuenta desde su marca o cambia los filtros." action={<ButtonLink href="/brands">Ir a Marcas</ButtonLink>} />
      ) : !visibleThreads.length ? (
        <EmptyState
          title={onlyErrors ? 'Sin errores en los comentarios recientes' : status === 'nuevos' ? 'Todo al día' : 'Sin comentarios con este filtro'}
          body={lastSync ? 'Las cuentas se revisan cada 15 minutos.' : 'Los comentarios aparecerán después de la primera revisión de las cuentas.'}
        />
      ) : (
        <ul className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleThreads.map((thread) => {
            const key = thread.root.accountKey
            const account = inbox.firstByKey.get(key)!
            const threadBrands = (inbox.brandsByKey.get(key) ?? []).flatMap((id) => brandById.get(id) ?? [])
            const threadRules = rulesFor(inbox.brandsByKey.get(key) ?? [], account.network)
            return (
              <li key={thread.root.id}>
                <Thread thread={thread} account={account} post={inbox.posts.get(`${key}|${thread.root.externalPostId}`)} brands={threadBrands} rules={threadRules} now={now} />
              </li>
            )
          })}
        </ul>
      )}
      {inbox.capped && <Notice tone="neutral">Se muestran los comentarios más recientes. Usa los filtros para ver otros.</Notice>}
    </div>
  )
}
