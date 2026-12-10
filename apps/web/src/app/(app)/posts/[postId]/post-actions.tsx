'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArchiveRestore, CalendarX, Check, Copy, ExternalLink, Pencil, RotateCw, Trash2 } from 'lucide-react'
import { Button, Input, Notice, useConfirm } from '@/components/ui'
import { approvePost, duplicatePost, markRemoved, removeFromNetwork, resolveReview, restoreFromTrash, retryTarget, trashPost, unschedulePost, type ActionResult } from '../actions'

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

export function PostActions({ postId, canUnschedule, canApprove, canTrash, canEdit, inTrash }: { postId: string; canUnschedule: boolean; canApprove: boolean; canTrash: boolean; canEdit: boolean; inTrash: boolean }) {
  const router = useRouter()
  const { confirm } = useConfirm()
  const { pending, error, run } = useAction()
  if (inTrash) {
    return (
      <div className="space-y-2">
        <Button disabled={pending} onClick={() => run(() => restoreFromTrash(postId))}><ArchiveRestore aria-hidden />Restaurar como borrador</Button>
        {error && <Notice>{error}</Notice>}
      </div>
    )
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canApprove && <Button variant="primary" disabled={pending} onClick={() => run(() => approvePost(postId))}><Check aria-hidden />Aprobar</Button>}
        {canEdit && <Button onClick={() => router.push(`/posts/${postId}/edit`)}><Pencil aria-hidden />Editar</Button>}
        <Button disabled={pending} onClick={() => run(() => duplicatePost(postId), (r) => r.ok && router.push(`/posts/${r.postId}/edit`))}><Copy aria-hidden />Duplicar como borrador</Button>
        {canUnschedule && <Button disabled={pending} onClick={() => run(() => unschedulePost(postId))}><CalendarX aria-hidden />Desprogramar</Button>}
        {canTrash && (
          <Button
            variant="danger"
            disabled={pending}
            onClick={async () => {
              const ok = await confirm({
                title: '¿Mandar a la papelera?',
                message: 'Lo programado deja de estar programado. Se puede restaurar durante 30 días desde Papelera.',
                confirmLabel: 'Mandar a la papelera',
                tone: 'danger',
              })
              if (ok) run(() => trashPost(postId), (r) => r.ok && router.push('/calendar'))
            }}
          >
            <Trash2 aria-hidden />Mandar a la papelera
          </Button>
        )}
      </div>
      {error && <Notice>{error}</Notice>}
    </div>
  )
}

export function TargetActions({ postId, targetId, status, networkLabel, permalink: link, removable }: {
  postId: string
  targetId: string
  status: string
  networkLabel: string
  permalink: string | null
  /** La red se borra desde aquí (ver removal_mode en la migración 20261202000002). */
  removable: boolean
}) {
  const { pending, error, run } = useAction()
  const { confirm } = useConfirm()
  const [permalink, setPermalink] = useState('')
  const [manual, setManual] = useState(false)
  if (status === 'removing') return <p className="text-meta text-muted">Eliminando de {networkLabel}…</p>
  if (status === 'published') {
    const markDone = async () => {
      const ok = await confirm({
        title: `¿Ya no aparece en ${networkLabel}?`,
        message: 'Se marcará como eliminada en el Planner y se conservarán sus estadísticas.',
        details: [{ label: 'Red', value: networkLabel }],
        confirmLabel: 'Sí, ya la borré',
      })
      if (ok) run(() => markRemoved(postId, targetId))
    }
    const showManual = manual || !removable
    return (
      <div className="space-y-1">
        {showManual ? (
          <div className="flex flex-wrap items-center gap-2 text-meta text-muted">
            <span>Bórrala en la app de {networkLabel}</span>
            {link && <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-info-text hover:underline">abrir<ExternalLink className="size-3" aria-hidden /></a>}
            <Button size="sm" disabled={pending} onClick={markDone}>Ya la borré</Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="danger"
              disabled={pending}
              onClick={async () => {
                const ok = await confirm({
                  title: `¿Eliminar de ${networkLabel}?`,
                  message: 'Se borrará directamente de la red social y no se puede deshacer. Las estadísticas se conservan.',
                  details: [{ label: 'Red', value: networkLabel }],
                  confirmLabel: `Eliminar de ${networkLabel}`,
                  tone: 'danger',
                })
                if (ok) run(async () => {
                  const r = await removeFromNetwork(postId, targetId)
                  if (r.ok && r.mode === 'manual') setManual(true)
                  return r.ok ? { ok: true, postId } : { ok: false, error: r.error, postId }
                })
              }}
            >
              <Trash2 aria-hidden />Eliminar de {networkLabel}
            </Button>
            <button type="button" className="text-meta text-muted hover:underline" disabled={pending} onClick={markDone}>Ya la borré a mano</button>
          </div>
        )}
        {error && <p className="text-meta text-danger-text">{error}</p>}
      </div>
    )
  }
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
          <Button
            size="sm"
            disabled={pending}
            onClick={async () => {
              const ok = await confirm({
                title: '¿Confirmar que no salió?',
                message: 'Quedará como fallida para que puedas reintentarla. Asegúrate de que NO aparece publicada en la cuenta.',
                details: [{ label: 'Red', value: networkLabel }],
                confirmLabel: 'Confirmar que no salió',
                tone: 'danger',
              })
              if (ok) run(() => resolveReview(postId, targetId, false, ''))
            }}
          >
            No salió
          </Button>
        </div>
        {error && <p className="text-meta text-danger-text">{error}</p>}
      </div>
    )
  }
  return null
}
