'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArchiveRestore, Trash2 } from 'lucide-react'
import { BrandDot, Button, Card, Notice, StatusBadge, useConfirm } from '@/components/ui'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import type { TargetStatus } from '@/lib/posts/status'
import type { TrashItem } from '@/lib/posts/trash'
import type { BrandLite } from '@/lib/posts/queries'
import { TEAM_TZ } from '@/lib/time'
import { purgeFromTrash, restoreFromTrash, type ActionResult } from '../posts/actions'

const DAY = 86_400_000
const day = (ms: number) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: TEAM_TZ }).format(new Date(ms)).replace('.', '')

export function TrashList({ items }: { items: (TrashItem & { brand: BrandLite | null })[] }) {
  const router = useRouter()
  const { confirm } = useConfirm()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<ActionResult>) => start(async () => {
    setError(null)
    const r = await fn()
    if (!r.ok) setError(r.error)
    router.refresh()
  })
  const now = Date.now()
  return (
    <div className="space-y-2">
      {error && <Notice>{error}</Notice>}
      <ul className="space-y-2">
        {items.map((item) => {
          const deleted = new Date(item.deletedAt).getTime()
          const ago = Math.max(0, Math.floor((now - deleted) / DAY))
          const allRemoved = item.networks.length > 0 && item.networks.every((n) => n.status === 'removed')
          return (
            <li key={item.postId}>
              <Card className="space-y-2 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {item.brand && <><BrandDot color={item.brand.color} /><span className="text-group text-fg">{item.brand.name}</span></>}
                  <span className="text-meta text-muted">
                    {ago === 0 ? 'Hoy' : ago === 1 ? 'Hace 1 día' : `Hace ${ago} días`} · se borra el {day(deleted + 30 * DAY)}
                  </span>
                </div>
                <Link href={`/posts/${item.postId}`} className="line-clamp-2 text-body text-fg hover:underline">
                  {item.caption || item.title || <span className="text-muted">Sin texto</span>}
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  {item.networks.map((n, i) => (
                    <span key={i} className="inline-flex items-center gap-1 text-meta text-muted">
                      {NETWORK_LABEL[n.network as keyof typeof NETWORK_LABEL] ?? n.network}
                      <StatusBadge status={n.status as TargetStatus} />
                    </span>
                  ))}
                  <span className="ml-auto flex gap-2">
                    {!allRemoved && (
                      <Button size="sm" disabled={pending} onClick={() => run(() => restoreFromTrash(item.postId))}>
                        <ArchiveRestore aria-hidden />Restaurar
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={pending}
                      onClick={async () => {
                        const ok = await confirm({
                          title: '¿Eliminar para siempre?',
                          message: 'Se borra definitivamente del Planner. Lo que ya se publicó no cambia en las redes.',
                          details: [
                            ...(item.brand ? [{ label: 'Marca', value: item.brand.name }] : []),
                            { label: 'Publicación', value: (item.title || item.caption || 'Sin texto').slice(0, 80) },
                          ],
                          confirmLabel: 'Eliminar ya',
                          tone: 'danger',
                        })
                        if (ok) run(() => purgeFromTrash(item.postId))
                      }}
                    >
                      <Trash2 aria-hidden />Eliminar ya
                    </Button>
                  </span>
                </div>
              </Card>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
