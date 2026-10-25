import Link from 'next/link'
import { BrandDot, EmptyState, PageHeader, StatusBadge, Tag } from '@/components/ui'
import { FORMAT_LABEL, NETWORK_LABEL } from '@/lib/posts/formats'
import { loadPending } from '@/lib/posts/queries'
import { utcToBrandLocal } from '@/lib/time'

const HELP: Record<string, string> = {
  needs_review: 'Meta no confirmó si salió: revisa la cuenta y márcalo.',
  failed: 'No se publicó. Revisa el error y reinténtalo o edítalo.',
  expired: 'No salió a tiempo. Reprográmala o reinténtala.',
  paused: 'La cuenta necesita reconectarse; al reconectar se reanuda sola.',
  pending_approval: 'La creó Claude: revísala y apruébala.',
}

export default async function PendingPage() {
  const items = await loadPending()
  return (
    <div className="space-y-4">
      <PageHeader title="Pendientes" subtitle={items.length ? `${items.length} por atender` : 'Lo que necesita a una persona'} />
      {items.length === 0 ? (
        <EmptyState title="Todo en orden" body="No hay publicaciones que necesiten tu atención." />
      ) : (
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.targetId}>
              <Link href={`/posts/${i.postId}`} className="block space-y-1.5 rounded-row border border-line bg-surface px-3 py-2.5 hover:border-line-strong">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={i.status} />
                  <BrandDot color={i.brand.color} />
                  <span className="text-group text-fg">{i.brand.name}</span>
                  <span className="text-meta text-muted">{NETWORK_LABEL[i.network]} · {i.accountName}</span>
                  <Tag>{FORMAT_LABEL[i.format]}</Tag>
                  {i.scheduledAt && <span className="ml-auto font-mono text-meta text-muted">{utcToBrandLocal(i.scheduledAt, i.brand.timezone).replace('T', ' ')}</span>}
                </div>
                {i.caption && <p className="truncate text-body text-fg-2">{i.caption}</p>}
                <p className={i.lastError ? 'text-meta text-danger-text' : 'text-meta text-muted'}>{i.lastError ?? HELP[i.status]}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
