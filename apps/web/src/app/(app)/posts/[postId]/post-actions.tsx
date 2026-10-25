'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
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
        {canEdit && <button type="button" onClick={() => router.push(`/posts/${postId}/edit`)} className="rounded-md border px-3 py-1.5 text-sm">Editar</button>}
        {canApprove && <button type="button" disabled={pending} onClick={() => run(() => approvePost(postId))} className="rounded-md bg-violet-700 px-3 py-1.5 text-sm text-white">Aprobar</button>}
        {canUnschedule && <button type="button" disabled={pending} onClick={() => run(() => unschedulePost(postId))} className="rounded-md border px-3 py-1.5 text-sm">Desprogramar</button>}
        {canDelete && (
          <button
            type="button"
            disabled={pending}
            onClick={() => confirm('¿Borrar esta publicación?') && run(() => deletePost(postId), (r) => r.ok && router.push('/calendar'))}
            className="rounded-md border border-red-300 px-3 py-1.5 text-sm text-red-700"
          >
            Borrar
          </button>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  )
}

export function TargetActions({ postId, targetId, status }: { postId: string; targetId: string; status: string }) {
  const { pending, error, run } = useAction()
  const [permalink, setPermalink] = useState('')
  if (status === 'failed' || status === 'expired') {
    return (
      <div className="space-y-1">
        <button type="button" disabled={pending} onClick={() => run(() => retryTarget(postId, targetId))} className="rounded-md border px-2 py-1 text-sm">Reintentar ahora</button>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
    )
  }
  if (status === 'needs_review') {
    return (
      <div className="space-y-2 rounded-md bg-yellow-50 p-2 text-sm">
        <p>Meta no confirmó si salió. Revisa la cuenta y dinos qué pasó:</p>
        <input value={permalink} onChange={(e) => setPermalink(e.target.value)} placeholder="Enlace de la publicación (opcional)" className="w-full rounded-md border px-2 py-1" />
        <div className="flex gap-2">
          <button type="button" disabled={pending} onClick={() => run(() => resolveReview(postId, targetId, true, permalink))} className="rounded-md bg-green-700 px-2 py-1 text-white">Sí salió</button>
          <button type="button" disabled={pending} onClick={() => confirm('Si no salió, quedará como fallida y podrás reintentarla. ¿Seguro que NO aparece en la cuenta?') && run(() => resolveReview(postId, targetId, false, ''))} className="rounded-md border px-2 py-1">No salió</button>
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
    )
  }
  return null
}
