import Link from 'next/link'
import { loadBrands, loadCalendar } from '@/lib/posts/queries'
import { dayKeyInTz, monthGrid, shiftDay, weekDays } from '@/lib/time'
import { CalendarGrid } from './calendar-grid'

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ vista?: string; dia?: string; marca?: string }> }) {
  const { vista, dia, marca } = await searchParams
  const view = vista === 'semana' ? 'semana' : 'mes'
  const brands = await loadBrands()
  const brandId = brands.some((b) => b.id === marca) ? marca : undefined
  // "Hoy" en la zona de la marca filtrada; sin filtro, la del equipo.
  const tz = brands.find((b) => b.id === brandId)?.timezone ?? 'America/Mexico_City'
  const today = dayKeyInTz(new Date().toISOString(), tz)
  const anchor = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : today
  const [year, month] = anchor.split('-').map(Number)
  const days = view === 'mes' ? monthGrid(year, month) : weekDays(anchor)
  // Un día de margen a cada lado: las zonas horarias pueden mover una publicación de día.
  const fromIso = `${shiftDay(days[0], -1)}T00:00:00Z`
  const toIso = `${shiftDay(days[days.length - 1], 2)}T00:00:00Z`

  const items = await loadCalendar(fromIso, toIso, brandId)

  const step = (delta: number) => (view === 'mes' ? `${new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 10)}` : shiftDay(anchor, 7 * delta))
  const href = (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ vista: view, dia: anchor, marca: brandId, ...params }).filter(([, v]) => v) as [string, string][])
    return `/calendar?${q.toString()}`
  }
  const title = view === 'mes' ? `${MONTHS[month - 1]} ${year}` : `Semana del ${Number(days[0].slice(8))} ${MONTHS[Number(days[0].slice(5, 7)) - 1]}`

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold capitalize">{title}</h1>
        <div className="flex gap-1">
          <Link href={href({ dia: step(-1) })} className="rounded-md border px-2 py-1 text-sm">←</Link>
          <Link href={href({ dia: today })} className="rounded-md border px-2 py-1 text-sm">Hoy</Link>
          <Link href={href({ dia: step(1) })} className="rounded-md border px-2 py-1 text-sm">→</Link>
        </div>
        <div className="flex gap-1">
          <Link href={href({ vista: 'mes' })} className={`rounded-md px-2 py-1 text-sm ${view === 'mes' ? 'bg-black text-white' : 'border'}`}>Mes</Link>
          <Link href={href({ vista: 'semana' })} className={`rounded-md px-2 py-1 text-sm ${view === 'semana' ? 'bg-black text-white' : 'border'}`}>Semana</Link>
        </div>
        <div className="ml-auto flex flex-wrap gap-1">
          <Link href={href({ marca: '' })} className={`rounded-md px-2 py-1 text-sm ${!brandId ? 'bg-black text-white' : 'border'}`}>Todas</Link>
          {brands.map((b) => (
            <Link key={b.id} href={href({ marca: b.id })} className={`flex items-center gap-1 rounded-md px-2 py-1 text-sm ${brandId === b.id ? 'bg-black text-white' : 'border'}`}>
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: b.color }} />
              {b.name}
            </Link>
          ))}
        </div>
      </div>
      <CalendarGrid days={days} items={items} currentMonth={view === 'mes' ? anchor.slice(0, 7) : null} today={today} newPostBrandId={brandId ?? null} />
    </div>
  )
}
