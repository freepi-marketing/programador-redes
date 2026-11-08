'use client'

import { useActionState } from 'react'
import { Badge, Button, Notice, Textarea } from '@/components/ui'
import { updateVoiceGuide, type BrandFormState } from '../actions'

/** Lo que lee "Sugerir con IA" para escribir como la marca. */
export function VoiceGuideForm({ brandId, guide }: { brandId: string; guide: string }) {
  const [state, formAction, pending] = useActionState<BrandFormState, FormData>(updateVoiceGuide.bind(null, brandId), {})
  return (
    <form action={formAction} className="space-y-3">
      <Textarea
        name="voice_guide"
        rows={14}
        maxLength={20_000}
        defaultValue={guide}
        placeholder="Cómo habla la marca: tono, palabras sí y no, emojis, largo de los captions, cierres y llamadas a la acción…"
        aria-label="Guía de voz"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>{pending ? 'Guardando…' : 'Guardar guía'}</Button>
        {state.saved && <Badge tone="success">Guardado</Badge>}
        <span className="text-meta text-muted">La usa “Sugerir con IA” en el editor. Viene de la bóveda de marca; si cambias la bóveda, actualízala aquí.</span>
      </div>
      {state.error && <Notice>{state.error}</Notice>}
    </form>
  )
}
