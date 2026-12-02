'use client'

import { useActionState } from 'react'
import { Button, Field, Notice, Select, Textarea } from '@/components/ui'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { testRule, type TestState } from './auto-reply-actions'

/** No envía nada: dice qué regla aplicaría y con qué texto. */
export function RuleTester({ brandId, networks }: { brandId: string; networks: string[] }) {
  const [state, formAction, pending] = useActionState<TestState, FormData>(testRule.bind(null, brandId), {})
  return (
    <form action={formAction} className="space-y-3">
      <h3 className="font-medium text-fg">Probar un comentario</h3>
      <Field label="Comentario">
        <Textarea name="text" rows={2} placeholder="¿Cuánto cuesta?" />
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Red">
          <Select name="network" defaultValue={networks[0]}>
            {networks.map((n) => <option key={n} value={n}>{NETWORK_LABEL[n as keyof typeof NETWORK_LABEL] ?? n}</option>)}
          </Select>
        </Field>
        <Field label="Origen">
          <Select name="origin" defaultValue="organico">
            <option value="organico">Orgánico</option>
            <option value="anuncios">Anuncio</option>
          </Select>
        </Field>
        <Button type="submit" disabled={pending}>{pending ? 'Probando…' : 'Probar'}</Button>
      </div>
      {state.error && <Notice>{state.error}</Notice>}
      {state.result && (
        <Notice tone="info">
          <span className="block">{state.result}</span>
          {state.reply && <span className="mt-1 block whitespace-pre-wrap break-words">Respondería: {state.reply}</span>}
          {state.dmText && (
            <span className="mt-1 block whitespace-pre-wrap break-words">
              DM en Instagram: {state.dmText}
              {state.dmButtons?.length ? ` · Botones: ${state.dmButtons.map((b) => b.title).join(', ')}` : ''}
            </span>
          )}
        </Notice>
      )}
      <p className="text-meta text-muted">Las reglas de publicaciones específicas solo se prueban con comentarios reales.</p>
    </form>
  )
}
