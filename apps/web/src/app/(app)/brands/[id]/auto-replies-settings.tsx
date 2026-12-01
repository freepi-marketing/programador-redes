'use client'

import { useActionState, useState, useTransition } from 'react'
import { Badge, Button, Field, Notice, Textarea } from '@/components/ui'
import { saveBlockWords, setAutoReplies } from './auto-reply-actions'

export function AutoRepliesSettings({ brandId, enabled, blockWords }: { brandId: string; enabled: boolean; blockWords: string[] }) {
  const [on, setOn] = useState(enabled)
  const [toggleError, setToggleError] = useState<string>()
  const [pending, startTransition] = useTransition()
  const [state, formAction, saving] = useActionState(saveBlockWords.bind(null, brandId), {})

  const toggle = (next: boolean) => {
    setOn(next)
    setToggleError(undefined)
    startTransition(async () => {
      const result = await setAutoReplies(brandId, next)
      if (result.error) {
        setOn(!next)
        setToggleError(result.error)
      }
    })
  }

  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-body text-fg">
        <input type="checkbox" className="size-4 accent-pink" checked={on} disabled={pending} onChange={(e) => toggle(e.target.checked)} />
        Encendidas para esta marca
      </label>
      {!on && <p className="text-meta text-muted">Apagadas: ninguna regla responde, aunque esté activa.</p>}
      {toggleError && <Notice>{toggleError}</Notice>}

      <form action={formAction} className="space-y-3">
        <Field label="Palabras que bloquean" hint="Separadas por comas. Si un comentario trae alguna, no se responde solo y llega a la Bandeja.">
          <Textarea name="block_words" rows={2} defaultValue={blockWords.join(', ')} placeholder="estafa, queja, reembolso" />
        </Field>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar palabras'}</Button>
          {state.saved && <Badge tone="success">Guardado</Badge>}
        </div>
        {state.error && <Notice>{state.error}</Notice>}
      </form>
    </div>
  )
}
