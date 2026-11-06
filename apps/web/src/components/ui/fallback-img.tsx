'use client'

import { useEffect, useRef, useState } from 'react'

/** Imagen que, si no carga (enlace vencido o foto aún no guardada), muestra lo de respaldo. */
export function FallbackImg({ src, className, fallback }: { src: string | null | undefined; className?: string; fallback: React.ReactNode }) {
  const [failed, setFailed] = useState(false)
  const ref = useRef<HTMLImageElement>(null)
  // Si falló antes de que React se conectara, onError ya no llega: se revisa al montar.
  useEffect(() => {
    const img = ref.current
    if (img?.complete && img.naturalWidth === 0) setFailed(true)
  }, [src])
  if (!src || failed) return <>{fallback}</>
  return <img ref={ref} src={src} alt="" className={className} onError={() => setFailed(true)} />
}
