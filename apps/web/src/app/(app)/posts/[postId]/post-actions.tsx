'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarX, Check, Pencil, RotateCw, Trash2 } from 'lucide-react'
import { Button, Input, Notice } from '@/components/ui'
import { approvePost, deletePost, resolveReview, retryTarget, unschedulePost, type ActionResult } from '../actions'

function useAction() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<ActionResult>, after?: (r: ActionResult) => void) =>
    start(async () => {
      setError(null)
      const r = await fn()
      if (!r.ok) setError(r.error)
      after?.(r)
      router.refresh()
    })
  return { pending, error, run }
}

export function PostActions({ postId, canUnschedule, canApprove, canDelete, canEdit }: { postId: string; canUnschedule: boolean; canApprove: boolean; canDelete: boolean; canEdit: boolean }) {
  const router = useRouter()
  const { pending, error, run } = useAction()
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canApprove && <Button variant="primary" disabled={pending} onClick={() => run(() => approvePost(postId))}><Check aria-hidden />Aprobar</Button>}
        {canEdit && <Button onClick={() => router.push(`/posts/${postId}/edit`)}><Pencil aria-hidden />Editar</Button>}
        {canUnschedule && <Button disabled={pending} onClick={() => run(() => unschedulePost(postId))}><CalendarX aria-hidden />Desprogramar</Button>}
        {canDelete && (
          <Button
            variant="danger"
            disabled={pending}
            onClick={() => confirm('¿Borrar esta publicación?') && run(() => deletePost(postId), (r) => r.ok && router.push('/calendar'))}
          >
            <Trash2 aria-hidden />Borrar
          </Button>
        )}
      </div>
      {error && <Notice>{error}</Notice>}
    </div>
  )
}

export function TargetActions({ postId, targetId, status }: { postId: string; targetId: string; status: string }) {
  const { pending, error, run } = useAction()
  const [permalink, setPermalink] = useState('')
  if (status === 'failed' || status === 'expired') {
    return (
      <div className="space-y-1">
        <Button size="sm" disabled={pending} onClick={() => run(() => retryTarget(postId, targetId))}><RotateCw aria-hidden />Reintentar ahora</Button>
        {error && <p className="text-meta text-danger-text">{error}</p>}
      </div>
    )
  }
  if (status === 'needs_review') {
    return (
      <div className="space-y-2 rounded-ctrl bg-active-soft p-3 text-body text-fg">
        <p>Meta no confirmó si salió. Revisa la cuenta y dinos qué pasó:</p>
        <Input value={permalink} onChange={(e) => setPermalink(e.target.value)} placeholder="Enlace de la publicación (opcional)" />
        <div className="flex gap-2">
          <Button size="sm" variant="primary" disabled={pending} onClick={() => run(() => resolveReview(postId, targetId, true, permalink))}>Sí salió</Button>
          <Button size="sm" disabled={pending} onClick={() => confirm('Si no salió, quedará como fallida y podrás reintentarla. ¿Seguro que NO aparece en la cuenta?') && run(() => resolveReview(postId, targetId, false, ''))}>No salió</Button>
        </div>
        {error && <p className="text-meta text-danger-text">{error}</p>}
      </div>
    )
  }
  return null
}
