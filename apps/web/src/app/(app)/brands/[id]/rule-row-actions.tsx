'use client'

import { useState, useTransition } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { Button, ButtonLink } from '@/components/ui'
import { deleteRule, moveRule, setRuleEnabled } from './auto-reply-actions'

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
  const run = (action: () => Promise<{ error?: string }>) => {
    setError(undefined)
    startTransition(async () => {
      const result = await action()
      if (result.error) setError(result.error)
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button size="sm" variant="ghost" aria-label="Subir" disabled={pending || first} onClick={() => run(() => moveRule(brandId, ruleId, true))}><ArrowUp aria-hidden /></Button>
      <Button size="sm" variant="ghost" aria-label="Bajar" disabled={pending || last} onClick={() => run(() => moveRule(brandId, ruleId, false))}><ArrowDown aria-hidden /></Button>
      <Button size="sm" disabled={pending} onClick={() => run(() => setRuleEnabled(brandId, ruleId, !enabled))}>{enabled ? 'Pausar' : 'Activar'}</Button>
      <ButtonLink size="sm" href={`/brands/${brandId}/respuestas/${ruleId}`}>Editar</ButtonLink>
      <Button
        size="sm"
        variant="danger"
        disabled={pending}
        onClick={() => { if (confirm(`¿Borrar la regla “${name}”?`)) run(() => deleteRule(brandId, ruleId)) }}
      >
        Borrar
      </Button>
      {error && <span className="w-full text-meta text-danger-text">{error}</span>}
    </div>
  )
}
