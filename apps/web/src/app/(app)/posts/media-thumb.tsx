/** Miniatura de un archivo. Un video recién subido aún no tiene miniatura: se muestra su primer cuadro desde la copia local. */
export function MediaThumb({ url, kind, className }: { url: string; kind: 'image' | 'video'; className?: string }) {
  if (kind === 'video' && url.startsWith('blob:')) {
    return <video src={`${url}#t=0.1`} muted playsInline preload="metadata" aria-hidden className={className} />
  }
  return <img src={url} alt="" className={className} />
}
