'use client'

import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/ui/cn'
import { useConfirm } from './confirm-dialog'

const SIZE = { lg: 'md:max-w-6xl', md: 'md:max-w-3xl', sm: 'md:max-w-md' } as const

/**
 * Ventana sobre la página: Esc o la X la cierran; no se cierra al hacer clic fuera
 * para no perder lo que se está escribiendo. Si algo de adentro marca `data-dirty`, pregunta antes de cerrar.
 * Bloquea el scroll del fondo y devuelve el foco al cerrar.
 */
export const DISCARD_PROMPT = '¿Cerrar sin guardar? Se pierden los cambios.'

export function Modal({ title, header, size = 'lg', onClose, children }: {
  title: string
  header?: React.ReactNode
  size?: keyof typeof SIZE
  onClose: () => void
  children: React.ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  const { confirm } = useConfirm()
  const tryClose = async () => {
    if (panel.current?.querySelector('[data-dirty="true"]')) {
      const ok = await confirm({
        title: '¿Cerrar sin guardar?',
        message: 'Se perderán los cambios que no hayas guardado.',
        details: [{ label: 'Ventana', value: title }],
        confirmLabel: 'Cerrar sin guardar',
        tone: 'danger',
      })
      if (!ok) return
    }
    onClose()
  }
  const closeRef = useRef(tryClose)
  useEffect(() => {
    closeRef.current = tryClose
  })

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    // Si un campo de adentro ya tomó el foco (autoFocus), se respeta.
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      // Con un confirm abierto o una tecla repetida no se encadenan cierres.
      if (e.key === 'Escape' && !e.repeat) closeRef.current()
    }
    // Un archivo soltado fuera de la zona de subida no debe abrirse en el navegador (se perdería lo escrito).
    const blockFileDrop = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('dragover', blockFileDrop)
    document.addEventListener('drop', blockFileDrop)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('dragover', blockFileDrop)
      document.removeEventListener('drop', blockFileDrop)
      document.body.style.overflow = overflow
      previous?.focus()
    }
  }, [])

  return (
    <div className="fixed inset-0 z-40 flex items-stretch justify-center bg-scrim backdrop-blur-sm md:items-center md:p-6">
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn('flex max-h-full w-full flex-col overflow-hidden bg-surface shadow-modal outline-none md:max-h-[92vh] md:rounded-float md:border md:border-line', SIZE[size])}
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{header ?? <h2 className="text-section text-fg">{title}</h2>}</div>
          <button type="button" onClick={tryClose} aria-label="Cerrar" className="grid size-8 shrink-0 place-items-center rounded-ctrl text-fg-2 hover:bg-line/50 hover:text-fg">
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
