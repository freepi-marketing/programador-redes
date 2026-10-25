import Link from 'next/link'
import { FORMAT_LABEL, NETWORK_LABEL } from '@/lib/posts/formats'
import { loadPending } from '@/lib/posts/queries'
import { STATUS_CLASS, STATUS_LABEL } from '@/lib/posts/status'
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
      <h1 className="text-xl font-semibold">Pendientes</h1>
      {items.length === 0 && <p className="text-sm text-gray-500">Nada pendiente. Todo va en orden.</p>}
      <ul className="divide-y rounded-lg border">
        {items.map((i) => (
          <li key={i.targetId}>
            <Link href={`/posts/${i.postId}`} className="block space-y-1 p-3 hover:bg-gray-50">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-2 py-0.5 text-xs ${STATUS_CLASS[i.status]}`}>{STATUS_LABEL[i.status]}</span>
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: i.brand.color }} />
                <span className="font-medium">{i.brand.name}</span>
                <span className="text-sm text-gray-500">{NETWORK_LABEL[i.network]} · {i.accountName} · {FORMAT_LABEL[i.format]}</span>
                {i.scheduledAt && <span className="ml-auto text-sm text-gray-500">{utcToBrandLocal(i.scheduledAt, i.brand.timezone).replace('T', ' ')}</span>}
              </div>
              <p className="truncate text-sm text-gray-600">{i.caption}</p>
              <p className="text-xs text-gray-500">{i.lastError ?? HELP[i.status]}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
