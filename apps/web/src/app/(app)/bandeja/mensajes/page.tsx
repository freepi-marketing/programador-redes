import Link from 'next/link'
import { Badge, BrandDot, ButtonLink, Card, EmptyState, PageHeader, Segmented } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { requireRole } from '@/lib/auth/server-role'
import { countNewComments } from '@/lib/comments/queries'
import { parseStatusFilter, STATUS_FILTERS } from '@/lib/comments/threads'
import {
  countNewDmConversations,
  dmWindowRemainingHours,
  isDmWindowOpen,
  loadDmConversations,
  loadDmMessages,
  participantDisplay,
} from '@/lib/messages/service'
import { loadBrands } from '@/lib/posts/queries'
import { timeAgo } from '@/lib/stats/summary'
import { createClient } from '@/lib/supabase/server'
import { cn } from '@/lib/ui/cn'
import { InboxTabs } from '../inbox-tabs'
import { DmComposer, SyncDmsButton } from './dm-composer'

type Params = { marca?: string; red?: string; estado?: string; hilo?: string }

const ATTACHMENT_LABEL: Record<string, string> = {
  template: 'Plantilla automática enviada',
  image: 'Imagen',
  video: 'Video',
  audio: 'Nota de voz',
  story_reply: 'Respuesta a historia',
  story_mention: 'Mención en historia',
  share: 'Publicación compartida',
  ig_reel: 'Reel compartido',
  reel: 'Reel compartido',
}

function formatMessageBody(text: string, attachmentType: string | null, direction: 'inbound' | 'outbound'): string {
  const clean = text.trim()
  if (clean) return clean
  if (attachmentType) return `[${ATTACHMENT_LABEL[attachmentType] ?? attachmentType}]`
  return direction === 'outbound' ? '[Plantilla automática enviada]' : '[Adjunto]'
}

export default async function MessagesPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireRole(['admin', 'community'])
  const params = await searchParams
  const brands = await loadBrands()
  const brand = brands.find((b) => b.id === params.marca) ?? null
  const network = params.red === 'instagram' || params.red === 'facebook' ? params.red : null
  const status = parseStatusFilter(params.estado)
  const now = Date.now()

  const href = (over: Partial<Params>) => {
    const values: Params = {
      marca: brand?.id,
      red: network ?? undefined,
      estado: status === 'nuevos' ? undefined : status,
      hilo: params.hilo,
      ...over,
    }
    const query = new URLSearchParams(Object.entries(values).filter(([, v]) => v) as [string, string][]).toString()
    return query ? `/bandeja/mensajes?${query}` : '/bandeja/mensajes'
  }

  const supabase = await createClient()
  const [conversations, unreadComments, unreadDms, accountsRes] = await Promise.all([
    loadDmConversations(supabase, { brandId: brand?.id ?? null, network, status }),
    countNewComments(),
    countNewDmConversations(),
    supabase.from('social_accounts').select('id, display_name, network').in('network', ['instagram', 'facebook']),
  ])

  const selected = conversations.find((c) => c.id === params.hilo) ?? conversations[0] ?? null
  const messages = selected ? await loadDmMessages(supabase, selected.id, 50) : []
  const brandById = new Map(brands.map((b) => [b.id, b]))
  const accountById = new Map((accountsRes.data ?? []).map((a) => [a.id, a]))

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bandeja"
        subtitle={`${unreadDms} ${unreadDms === 1 ? 'conversación nueva' : 'conversaciones nuevas'} · Instagram DM y Facebook Messenger`}
        actions={<SyncDmsButton brandId={brand?.id ?? null} network={network} />}
      />

      <div className="flex flex-wrap items-center gap-2">
        <InboxTabs active="mensajes" unreadComments={unreadComments} unreadDms={unreadDms} />
      </div>

      <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">
        <Segmented
          items={STATUS_FILTERS.map((s) => ({
            label: s.label,
            href: href({ estado: s.id === 'nuevos' ? undefined : s.id, hilo: undefined }),
            active: status === s.id,
          }))}
        />
        <Segmented
          items={[
            { label: 'Todas', href: href({ red: undefined, hilo: undefined }), active: !network },
            { label: 'Instagram', href: href({ red: 'instagram', hilo: undefined }), active: network === 'instagram' },
            { label: 'Facebook', href: href({ red: 'facebook', hilo: undefined }), active: network === 'facebook' },
          ]}
        />
        <span aria-hidden className="h-5 w-px shrink-0 bg-line" />
        <nav aria-label="Marca" className="flex shrink-0 gap-1.5">
          <ButtonLink href={href({ marca: undefined, hilo: undefined })} size="sm" variant="secondary" className={cn(!brand && 'border-pink/50 bg-primary-soft text-primary-text')}>
            Todas
          </ButtonLink>
          {brands.map((b) => (
            <ButtonLink key={b.id} href={href({ marca: b.id, hilo: undefined })} size="sm" variant="secondary" className={cn(brand?.id === b.id && 'border-pink/50 bg-primary-soft text-primary-text')}>
              <BrandDot color={b.color} />{b.name}
            </ButtonLink>
          ))}
        </nav>
      </div>

      {conversations.length === 0 ? (
        <EmptyState
          title={status === 'nuevos' ? 'Sin mensajes nuevos' : 'Sin conversaciones con este filtro'}
          body="Los mensajes nuevos de Instagram y Facebook llegan automáticamente en tiempo real. También puedes darle a Sincronizar para traer hilos recientes."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
          <Card className="max-h-[70vh] divide-y divide-line overflow-y-auto rounded-[22px] p-1">
            {conversations.map((c) => {
              const b = brandById.get(c.brand_id)
              const active = selected?.id === c.id
              const open24h = isDmWindowOpen(c.last_inbound_at, now)
              return (
                <Link
                  key={c.id}
                  href={href({ hilo: c.id })}
                  className={cn(
                    'block rounded-[18px] px-3 py-2.5 transition-colors',
                    active ? 'bg-nav-active text-fg' : 'hover:bg-line/40',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-fg">
                      <NetworkIcon network={c.network} className="size-3.5 shrink-0" />
                      <span className="truncate">{participantDisplay(c.participant_name, c.participant_id)}</span>
                    </span>
                    <span className="shrink-0 text-badge text-muted">{timeAgo(c.last_message_at, now)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-badge text-muted">
                    {b && <span className="inline-flex items-center gap-1"><BrandDot color={b.color} />{b.name}</span>}
                    {c.status === 'new' && <Badge tone="primary" size="xs">Nuevo</Badge>}
                    {c.status === 'answered' && <Badge tone="success" size="xs">Respondido</Badge>}
                    {!open24h && <Badge tone="neutral" size="xs">+24h</Badge>}
                  </div>
                  <p className="mt-1 line-clamp-1 text-meta text-fg-2">{c.last_message_preview || 'Sin texto'}</p>
                </Link>
              )
            })}
          </Card>

          {selected && (
            <Card className="flex max-h-[70vh] flex-col rounded-[22px] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-group text-fg">
                    <NetworkIcon network={selected.network} className="size-4 shrink-0" />
                    <span className="truncate">{participantDisplay(selected.participant_name, selected.participant_id)}</span>
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-meta text-muted">
                    {brandById.get(selected.brand_id) && (
                      <span className="inline-flex items-center gap-1">
                        <BrandDot color={brandById.get(selected.brand_id)!.color} />
                        {brandById.get(selected.brand_id)!.name}
                      </span>
                    )}
                    {accountById.get(selected.social_account_id) && (
                      <span>· {accountById.get(selected.social_account_id)!.display_name}</span>
                    )}
                  </p>
                </div>
                {isDmWindowOpen(selected.last_inbound_at, now) ? (
                  <Badge tone="success" size="xs">
                    Ventana activa ({dmWindowRemainingHours(selected.last_inbound_at, now)} h restantes)
                  </Badge>
                ) : (
                  <Badge tone="neutral" size="xs">Ventana de 24 h vencida</Badge>
                )}
              </div>

              <div className="my-3 flex-1 space-y-2 overflow-y-auto pr-1">
                {messages.length === 0 ? (
                  <p className="text-meta text-muted">Sin mensajes guardados todavía en este hilo.</p>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className={cn('flex flex-col', m.direction === 'outbound' ? 'items-end' : 'items-start')}>
                      <div
                        className={cn(
                          'max-w-[82%] rounded-[18px] px-3.5 py-2 text-body',
                          m.direction === 'outbound'
                            ? 'bg-primary-soft text-fg'
                            : 'border border-line bg-surface-2 text-fg',
                        )}
                      >
                        <p className="whitespace-pre-wrap break-words">
                          {formatMessageBody(m.text, m.attachment_type, m.direction)}
                        </p>
                      </div>
                      <time className="mt-0.5 px-1 text-badge text-muted" dateTime={m.sent_at}>
                        {timeAgo(m.sent_at, now)}
                      </time>
                    </div>
                  ))
                )}
              </div>

              <DmComposer
                conversationId={selected.id}
                windowOpen={isDmWindowOpen(selected.last_inbound_at, now)}
                isNew={selected.status === 'new'}
              />
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
