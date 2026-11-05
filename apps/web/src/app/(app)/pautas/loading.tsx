/** Esqueleto con la forma de la página mientras llegan las pautas. */
export default function Loading() {
  const bar = 'rounded-ctrl bg-line motion-safe:animate-pulse'
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Cargando pautas">
      <div className="space-y-2 border-b border-line pb-3">
        <div className={`${bar} h-6 w-28`} />
        <div className={`${bar} h-3 w-72 max-w-full`} />
      </div>
      <div className="grid gap-px overflow-hidden rounded-row border border-line bg-line lg:grid-cols-[1.4fr_1fr_1fr]">
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-2 bg-surface px-4 py-4">
            <div className={`${bar} h-3 w-20`} />
            <div className={`${bar} h-7 w-36`} />
          </div>
        ))}
      </div>
      <div className="divide-y divide-line overflow-hidden rounded-row border border-line bg-surface">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-2 px-4 py-3">
            <div className={`${bar} h-4 w-56 max-w-full`} />
            <div className={`${bar} h-3 w-80 max-w-full`} />
            <div className={`${bar} h-1.5 w-full`} />
          </div>
        ))}
      </div>
    </div>
  )
}
