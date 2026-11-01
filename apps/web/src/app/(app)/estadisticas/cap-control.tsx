'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button, Input } from '@/components/ui'
import { setCampaignCap } from './actions'

/** Fijar, cambiar o quitar el tope mensual. Solo decide cuándo avisar: en Meta no cambia nada. */
export function CapControl({ account, campaign, campaignName, cap, currency }: { account: string; campaign: string; campaignName: string; cap: number | null; currency: string }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(cap === null ? '' : String(cap))
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function save(raw: string | null) {
    setError(null)
    start(async () => {
      const result = await setCampaignCap(account, campaign, raw).catch(() => ({ error: 'No se pudo guardar el tope.' }))
      if (result.error) {
        setError(result.error)
        return
      }
      setEditing(false)
      router.refresh()
    })
  }

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="ghost" aria-label={`${cap === null ? 'Poner' : 'Cambiar'} tope de ${campaignName}`} onClick={() => { setValue(cap === null ? '' : String(cap)); setEditing(true) }}>{cap === null ? 'Poner tope' : 'Cambiar tope'}</Button>
        {cap !== null && <Button size="sm" variant="ghost" disabled={pending} aria-label={`Quitar tope de ${campaignName}`} onClick={() => save(null)}>Quitar</Button>}
        {error && <p role="alert" className="w-full text-meta text-danger-text">{error}</p>}
      </div>
    )
  }
  return (
    <form className="flex flex-wrap items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); save(value) }}>
      <Input inline autoFocus inputMode="decimal" className="w-28" aria-label={`Tope mensual de ${campaignName} en ${currency}`} placeholder={currency} value={value} onChange={(e) => setValue(e.target.value)} />
      <Button size="sm" variant="primary" type="submit" disabled={pending}>Guardar</Button>
      <Button size="sm" variant="ghost" type="button" disabled={pending} onClick={() => { setEditing(false); setError(null) }}>Cancelar</Button>
      {error && <p role="alert" className="w-full text-meta text-danger-text">{error}</p>}
    </form>
  )
}
