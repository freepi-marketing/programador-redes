'use client'

import { useEffect, useState } from 'react'
import { Check, Link2 } from 'lucide-react'

/** Por si el navegador bloquea el portapapeles moderno (permisos o navegadores viejos). */
function copyWithSelection(text: string): boolean {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.className = 'fixed -left-[9999px]'
  document.body.append(area)
  area.select()
  const copied = document.execCommand('copy')
  area.remove()
  return copied
}

/** Copia el enlace de la publicación; `compact` deja solo el ícono (tarjetas del tablero). */
export function CopyLink({ url, compact, className = '' }: { url: string; compact?: boolean; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')

  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => setState('idle'), 2000)
    return () => clearTimeout(timer)
  }, [state])

  const label = state === 'copied' ? 'Copiado' : state === 'failed' ? 'No se pudo copiar' : 'Copiar enlace'
  return (
    <button
      type="button"
      title={label}
      aria-label={compact ? label : undefined}
      onClick={async () => {
        const copied = await navigator.clipboard?.writeText(url).then(() => true, () => false)
        setState(copied || copyWithSelection(url) ? 'copied' : 'failed')
      }}
      className={`inline-flex items-center gap-1 rounded-ctrl text-control text-info-text hover:underline ${className}`}
    >
      {state === 'copied' ? <Check className="size-3.5" aria-hidden /> : <Link2 className="size-3.5" aria-hidden />}
      {!compact && label}
      <span className="sr-only" aria-live="polite">{compact && state !== 'idle' ? label : ''}</span>
    </button>
  )
}
