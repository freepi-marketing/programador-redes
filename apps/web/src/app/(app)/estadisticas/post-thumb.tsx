'use client'

import { useEffect, useRef, useState } from 'react'
import { NetworkIcon } from '@/components/ui/network-icon'
import type { Network } from '@programador/publishers/rules'

/** Las URL de miniaturas de las redes vencen: si la imagen no carga, queda el ícono de la red. */
export function PostThumb({ url, network }: { url: string | null; network: Network }) {
  const [failed, setFailed] = useState(false)
  const image = useRef<HTMLImageElement>(null)

  // Si falló antes de hidratar, onError ya no se dispara.
  useEffect(() => {
    if (image.current?.complete && image.current.naturalWidth === 0) setFailed(true)
  }, [])

  return (
    <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-ctrl bg-line text-fg-2">
      {url && !failed
        ? <img ref={image} src={url} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)} className="size-full object-cover" />
        : <NetworkIcon network={network} className="size-5" />}
    </span>
  )
}
