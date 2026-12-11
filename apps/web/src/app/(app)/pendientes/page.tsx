import Link from 'next/link'
import { BrandDot, EmptyState, PageHeader, Tag } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { BOARD_COLUMNS, isBoardEmpty } from '@/lib/posts/board'
import { FORMAT_LABEL, NETWORK_LABEL } from '@/lib/posts/formats'
import { loadBoard, type BoardItem } from '@/lib/posts/queries'
import { STATUS_LABEL } from '@/lib/posts/status'

import { CopyLink } from '../posts/copy-link'
import { Selectable, SelectionProvider, SelectToggle } from '@/components/selection'
import { cn } from '@/lib/ui/cn'
import type { Tone } from '@/lib/ui/tone'

const HELP: Record<string, string> = {
  needs_review: 'Meta no confirmó si salió: revisa la cuenta y márcalo.',
  failed: 'No se publicó. Revisa el error y reinténtalo o edítalo.',
  expired: 'No salió a tiempo. Reprográmala o reinténtala.',
  paused: 'La cuenta necesita reconectarse; al reconectar se reanuda sola.',
  pending_approval: 'La creó Claude: revísala y apruébala.',
}

/** "4 nov · 12:59" en la zona de la marca. */
const shortWhen = (iso: string, tz: string) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${parts.day} ${String(parts.month).replace('.', '')} · ${parts.hour}:${parts.minute}`
}

const TONE_DOT: Record<Tone, string> = {
  primary: 'bg-primary-text',
  active: 'bg-active-text',
  info: 'bg-info-text',
  success: 'bg-success-text',
  danger: 'bg-danger-text',
  neutral: 'bg-muted',
}

import { requireRole } from '@/lib/auth/server-role'
export default async function PendingPage() {
  await requireRole(['admin', 'community'])
  const board = await loadBoard()
  const attention = board.approval.total + board.problems.total
  return (
    <SelectionProvider>
    <div className="space-y-4">
      <PageHeader title="Pendientes" subtitle={attention ? `${attention} por atender` : 'Lo que necesita a una persona'} actions={isBoardEmpty(board) ? undefined : <SelectToggle />} />
      {isBoardEmpty(board) ? (
        <EmptyState title="Todo en orden" body="No hay publicaciones que necesiten tu atención." />
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {BOARD_COLUMNS.map((col) => {
            const { items, total } = board[col.id]
            return (
              <section key={col.id} id={`col-${col.id}`} className="scroll-mt-4 w-72 shrink-0 space-y-2.5 rounded-[22px] border border-line bg-surface p-3 lg:w-auto lg:min-w-0 lg:flex-1 lg:basis-0">
                <h2 className="flex items-center gap-2 px-1 pt-0.5">
                  <span aria-hidden className={cn('size-2 shrink-0 rounded-full', TONE_DOT[col.tone])} />
                  <span className="text-[13.5px] font-medium text-fg-2">{col.label}</span>
                  <span className="ml-auto text-[20px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-fg">{total}</span>
                </h2>
                {items.length === 0 ? (
                  <p className="rounded-[14px] bg-surface-2 px-3 py-6 text-center text-meta text-muted">Nada aquí</p>
                ) : (
                  <ul className="space-y-2">
                    {items.map((i) => <li key={i.targetId}><Selectable postId={i.postId} disabled={col.id === 'published'}><BoardCard item={i} problems={col.id === 'problems'} /></Selectable></li>)}
                    {total > items.length && <li className="px-1 text-meta text-muted">y {total - items.length} más</li>}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}
    </div>
    </SelectionProvider>
  )
}

function BoardCard({ item: i, problems }: { item: BoardItem; problems: boolean }) {
  const when = i.publishedAt ?? i.scheduledAt
  return (
    <div className="relative">
    <Link href={`/posts/${i.postId}`} className="flex gap-2.5 rounded-[14px] bg-surface-2 p-2.5 ring-1 ring-transparent transition-shadow hover:ring-line-strong">
      <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-ctrl" style={i.thumbUrl ? undefined : { backgroundColor: `${i.brand.color}26`, color: i.brand.color }}>
        {i.thumbUrl ? <img src={i.thumbUrl} alt="" className="size-full object-cover" /> : <NetworkIcon network={i.network} className="size-5" />}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-1.5">
          <BrandDot color={i.brand.color} />
          <span className="truncate text-meta font-medium text-fg">{i.brand.name}</span>
          {when && <span className="ml-auto shrink-0 font-mono text-meta tabular-nums text-muted">{shortWhen(when, i.brand.timezone)}</span>}
        </div>
        <div className="flex items-center gap-1.5 text-meta text-muted">
          <NetworkIcon network={i.network} className="size-3.5 shrink-0" />
          <span className="truncate" title={NETWORK_LABEL[i.network]}>
            {i.accountName ? <><span className="sr-only">{NETWORK_LABEL[i.network]}: </span>{i.accountName}</> : NETWORK_LABEL[i.network]}
          </span>
          <span className="ml-auto shrink-0"><Tag>{FORMAT_LABEL[i.format]}</Tag></span>
        </div>
        {i.caption && <p className="truncate text-meta text-fg-2">{i.caption}</p>}
        {problems && <span className="sr-only">Estado: {STATUS_LABEL[i.status]}.</span>}
        {problems && <p className={i.lastError ? 'line-clamp-2 text-meta text-danger-text' : 'text-meta text-muted'}>{i.lastError ?? HELP[i.status]}</p>}
      </div>
    </Link>
    {i.permalink && <CopyLink url={i.permalink} compact className="absolute bottom-2 right-2 p-1" />}
    </div>
  )
}
