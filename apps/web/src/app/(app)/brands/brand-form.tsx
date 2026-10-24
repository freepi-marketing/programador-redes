'use client'

import { useActionState } from 'react'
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
    <form action={formAction} className="max-w-md space-y-4">
      <label className="block">
        <span className="text-sm font-medium">Nombre</span>
        <input name="name" required maxLength={60} defaultValue={defaults?.name} className="mt-1 w-full rounded-md border px-3 py-2" />
      </label>
      <label className="block">
        <span className="text-sm font-medium">Color</span>
        <input name="color" type="color" defaultValue={defaults?.color ?? '#6366F1'} className="mt-1 h-10 w-20 rounded-md border" />
      </label>
      <label className="block">
        <span className="text-sm font-medium">Zona horaria</span>
        <select name="timezone" defaultValue={defaults?.timezone ?? 'America/Mexico_City'} className="mt-1 w-full rounded-md border px-3 py-2">
          {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
        </select>
      </label>
      <button disabled={pending} className="rounded-md bg-black px-4 py-2 text-white disabled:opacity-50">
        {pending ? 'Guardando…' : submitLabel}
      </button>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state.saved && <p className="text-sm text-green-700">Guardado.</p>}
    </form>
  )
}
