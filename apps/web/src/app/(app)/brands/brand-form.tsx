'use client'

import { useActionState } from 'react'
import { Badge, Button, Field, Input, Notice, Select } from '@/components/ui'
import { TIMEZONES, type BrandInput } from '@/lib/brands/schema'
import type { BrandFormState } from './actions'

type Props = {
  action: (prev: BrandFormState, formData: FormData) => Promise<BrandFormState>
  defaults?: BrandInput
  submitLabel: string
}

export function BrandForm({ action, defaults, submitLabel }: Props) {
  const [state, formAction, pending] = useActionState(action, {})
  return (
    <form action={formAction} className="space-y-4">
      <Field label="Nombre">
        <Input name="name" required maxLength={60} defaultValue={defaults?.name} />
      </Field>
      <Field label="Color">
        <input name="color" type="color" defaultValue={defaults?.color ?? '#6366F1'} className="h-9 w-16 cursor-pointer rounded-ctrl border border-line bg-bg p-1" />
      </Field>
      <Field label="Zona horaria">
        <Select name="timezone" defaultValue={defaults?.timezone ?? 'America/Mexico_City'}>
          {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
        </Select>
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>{pending ? 'Guardando…' : submitLabel}</Button>
        {state.saved && <Badge tone="success">Guardado</Badge>}
      </div>
      {state.error && <Notice>{state.error}</Notice>}
    </form>
  )
}
