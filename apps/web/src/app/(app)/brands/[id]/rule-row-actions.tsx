'use client'

import { useState, useTransition } from 'react'
import { ArrowDown, ArrowUp, Copy, History } from 'lucide-react'
import { Button, ButtonLink } from '@/components/ui'
import { deleteRule, duplicateRule, enqueueBackfillRule, moveRule, previewBackfillRule, setRuleEnabled } from './auto-reply-actions'

export function RuleRowActions({ brandId, ruleId, name, enabled, first, last }: {
  brandId: string
  ruleId: string
  name: string
  enabled: boolean
  first: boolean
  last: boolean
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const run = (action: () => Promise<{ error?: string }>) => {
    setError(undefined)
    setNotice(undefined)
    startTransition(async () => {
      const result = await action()
      if (result.error) setError(result.error)
    })
  }

  function backfill() {
    setError(undefined)
    setNotice(undefined)
    startTransition(async () => {
      const prev = await previewBackfillRule(brandId, ruleId)
      if (prev.error) { setError(prev.error); return }
      const total = prev.count ?? 0
      if (!total) { setNotice('No hay comentarios recientes sin responder que coincidan.'); return }
      const batch = Math.min(total, 25)
      if (!confirm(`Hay ${total} ${total === 1 ? 'comentario reciente sin responder' : 'comentarios recientes sin responder'} para “${name}”. ¿Encolar un lote seguro de ${batch} ahora?`)) return
      const res = await enqueueBackfillRule(brandId, ruleId)
      if (res.error) setError(res.error)
      else setNotice(`Se encolaron ${res.queued ?? 0}.${res.remaining ? ` Quedan ${res.remaining} para otro lote.` : ''}`)
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button size="sm" variant="ghost" aria-label="Subir" disabled={pending || first} onClick={() => run(() => moveRule(brandId, ruleId, true))}><ArrowUp aria-hidden /></Button>
      <Button size="sm" variant="ghost" aria-label="Bajar" disabled={pending || last} onClick={() => run(() => moveRule(brandId, ruleId, false))}><ArrowDown aria-hidden /></Button>
      <Button size="sm" disabled={pending} onClick={() => run(() => setRuleEnabled(brandId, ruleId, !enabled))}>{enabled ? 'Pausar' : 'Activar'}</Button>
      <ButtonLink size="sm" href={`/brands/${brandId}/respuestas/${ruleId}`}>Editar</ButtonLink>
      <Button size="sm" variant="ghost" aria-label={`Duplicar ${name}`} title="Duplicar regla" disabled={pending} onClick={() => run(() => duplicateRule(brandId, ruleId))}><Copy aria-hidden className="size-4" /></Button>
      {enabled && (
        <Button size="sm" variant="ghost" title="Aplicar a comentarios recientes (últimos 7 días)" disabled={pending} onClick={backfill}>
          <History aria-hidden className="size-4" />Recientes
        </Button>
      )}
      <Button
        size="sm"
        variant="danger"
        disabled={pending}
        onClick={() => { if (confirm(`¿Borrar la regla “${name}”?`)) run(() => deleteRule(brandId, ruleId)) }}
      >
        Borrar
      </Button>
      {error && <span className="w-full text-meta text-danger-text">{error}</span>}
      {notice && <span className="w-full text-meta text-info-text">{notice}</span>}
    </div>
  )
}
