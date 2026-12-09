'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCheck } from 'lucide-react'
import { Button } from '@/components/ui'
import { markAllCommentsRead } from './actions'

export function MarkAllReadButton({ brandId, network, scopeLabel }: { brandId: string | null; network: string | null; scopeLabel: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function onClick() {
    if (!confirm(`¿Marcar como leídos todos los comentarios nuevos de ${scopeLabel}? No se borran; siguen visibles en "Todos".`)) return
    setError(null)
    start(async () => {
      const res = await markAllCommentsRead({ brandId, network })
      if (!res.ok) setError(res.error)
      else router.refresh()
    })
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="secondary" disabled={pending} onClick={onClick}>
        <CheckCheck aria-hidden />{pending ? 'Marcando…' : 'Marcar todos como leídos'}
      </Button>
      {error && <span className="text-meta text-danger-text">{error}</span>}
    </div>
  )
}
