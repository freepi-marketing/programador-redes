'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Download } from 'lucide-react'
import { Button, Notice } from '@/components/ui'
import { importFromNotion, type NotionImportResult } from './notion-actions'

export function NotionImportButton({ brandId }: { brandId: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [result, setResult] = useState<NotionImportResult | null>(null)

  function run() {
    startTransition(async () => {
      setResult(null)
      const next = await importFromNotion(brandId).catch(() => ({ ok: false as const, error: 'No se pudo traer el calendario. Inténtalo de nuevo.' }))
      setResult(next)
      router.refresh()
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" onClick={run} disabled={pending} title="Copia las piezas como borradores. No cambia nada en Notion.">
        <Download aria-hidden />{pending ? 'Trayendo…' : 'Traer de Notion'}
      </Button>
      {result && <Notice tone={result.ok ? 'success' : 'danger'} className="py-1">{result.ok ? result.message : result.error}</Notice>}
    </div>
  )
}
