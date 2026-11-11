/** Esqueleto con la forma de la página mientras llegan las pautas. */
export default function Loading() {
  const bar = 'rounded-ctrl bg-line motion-safe:animate-pulse'
  const panel = 'rounded-[22px] border border-line bg-surface p-5'
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Cargando pautas">
      <div className="space-y-2">
        <div className={`${bar} h-3 w-72 max-w-full`} />
        <div className={`${bar} h-9 w-40`} />
      </div>
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-12">
        <div className={`${panel} col-span-2 space-y-3 lg:col-span-7`}>
          <div className={`${bar} h-3 w-20`} />
          <div className={`${bar} h-14 w-64 max-w-full`} />
          <div className={`${bar} h-3 w-full`} />
        </div>
        <div className="col-span-2 grid grid-cols-2 gap-3.5 lg:col-span-5 lg:grid-cols-1">
          {[0, 1].map((i) => (
            <div key={i} className={`${panel} space-y-2 p-4`}>
              <div className={`${bar} h-3 w-24`} />
              <div className={`${bar} h-7 w-32`} />
            </div>
          ))}
        </div>
        <div className={`${panel} col-span-2 space-y-4 lg:col-span-12`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-2">
              <div className={`${bar} h-4 w-56 max-w-full`} />
              <div className={`${bar} h-3 w-80 max-w-full`} />
              <div className={`${bar} h-1.5 w-full`} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
