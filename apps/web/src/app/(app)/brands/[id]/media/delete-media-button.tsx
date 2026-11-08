'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2 } from 'lucide-react'
import { deleteMediaAsset } from './actions'

export function DeleteMediaButton({ assetId, name }: { assetId: string; name: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!confirm(`¿Borrar "${name}"? No se puede deshacer.`)) return
        start(async () => {
          const r = await deleteMediaAsset(assetId)
          if ('error' in r) alert(r.error)
          else router.refresh()
        })
      }}
      aria-label={`Borrar ${name}`}
      title="Borrar archivo"
      className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-badge bg-scrim text-white opacity-0 transition-opacity hover:bg-danger-text focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100 disabled:opacity-50"
    >
      <Trash2 className="size-3.5" aria-hidden />
    </button>
  )
}
