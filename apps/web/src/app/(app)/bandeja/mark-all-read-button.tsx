'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCheck } from 'lucide-react'
import { Button, useConfirm } from '@/components/ui'
import { markAllCommentsRead } from './actions'

export function MarkAllReadButton({ brandId, network, scopeLabel }: { brandId: string | null; network: string | null; scopeLabel: string }) {
  const router = useRouter()
  const { confirm } = useConfirm()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  async function onClick() {
    const ok = await confirm({
      title: '¿Marcar todos como leídos?',
      message: 'El contador de nuevos se reiniciará para este filtro. Los comentarios no se borran y siguen visibles en "Todos".',
      details: [{ label: 'Filtro', value: scopeLabel }],
      confirmLabel: 'Marcar como leídos',
    })
    if (!ok) return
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
