'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2 } from 'lucide-react'
import { useConfirm } from '@/components/ui'
import { deleteMediaAsset } from './actions'

export function DeleteMediaButton({ assetId, name }: { assetId: string; name: string }) {
  const router = useRouter()
  const { confirm, alert } = useConfirm()
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({
          title: '¿Borrar archivo?',
          message: 'Se eliminará de la biblioteca y no se puede deshacer.',
          details: [{ label: 'Archivo', value: name }],
          confirmLabel: 'Borrar archivo',
          tone: 'danger',
        })
        if (!ok) return
        start(async () => {
          const r = await deleteMediaAsset(assetId)
          if ('error' in r) await alert({ title: 'No se pudo borrar', message: r.error, details: [{ label: 'Archivo', value: name }] })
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
