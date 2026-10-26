import { redirect } from 'next/navigation'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { BrandDot, ButtonLink, PageHeader, Segmented } from '@/components/ui'
import { loadAccounts, loadBrands, loadCalendar, loadLibrary, loadPost } from '@/lib/posts/queries'
import { isEditable } from '@/lib/posts/status'
import { dayKeyInTz, monthGrid, shiftDay, utcToBrandLocal, weekDays } from '@/lib/time'
import { BrandPickerModal } from './brand-picker-modal'
import { CalendarGrid } from './calendar-grid'
import { PostModal } from './post-modal'

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ vista?: string; dia?: string; marca?: string; nueva?: string; editar?: string; fecha?: string }> }) {
  const { vista, dia, marca, nueva, editar, fecha } = await searchParams
  const view = vista === 'semana' ? 'semana' : 'mes'
  const brands = await loadBrands()
  const brand = brands.find((b) => b.id === marca)
  const brandId = brand?.id
  // "Hoy" en la zona de la marca filtrada; sin filtro, la del equipo.
  const tz = brand?.timezone ?? 'America/Mexico_City'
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
  // La URL del calendario sin ventana abierta; siempre lleva '?' porque href pone vista y dia.
  const closeHref = href({})
  const withModal = (params: Record<string, string>) => `${closeHref}&${new URLSearchParams(params).toString()}`
  const newDay = fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : null

  let modal: React.ReactNode = null
  if (editar) {
    const bundle = await loadPost(editar)
    if (bundle) {
      if (!isEditable(bundle.targets)) redirect(`/posts/${editar}`)
      const library = await loadLibrary(bundle.brand.id, bundle.mediaIds)
      modal = (
        <PostModal
          closeHref={closeHref}
          brand={bundle.brand}
          accounts={bundle.accounts}
          library={library}
          statuses={bundle.targets.map((t) => t.status)}
          initial={{
            postId: editar,
            caption: bundle.post.base_caption,
            scheduledLocal: bundle.post.scheduled_at ? utcToBrandLocal(bundle.post.scheduled_at, bundle.brand.timezone) : '',
            mediaIds: bundle.mediaIds,
            targets: bundle.targets.map((t) => ({ accountId: t.social_account_id, format: t.format, captionOverride: t.caption_override ?? '' })),
          }}
        />
      )
    }
  } else if (nueva === 'elegir') {
    modal = (
      <BrandPickerModal
        closeHref={closeHref}
        options={brands.map((b) => ({ id: b.id, name: b.name, color: b.color, href: withModal(newDay ? { nueva: b.id, fecha: newDay } : { nueva: b.id }) }))}
      />
    )
  } else if (nueva) {
    const newBrand = brands.find((b) => b.id === nueva)
    if (newBrand) {
      const [accounts, library] = await Promise.all([loadAccounts(newBrand.id), loadLibrary(newBrand.id)])
      modal = (
        <PostModal
          closeHref={closeHref}
          brand={newBrand}
          accounts={accounts}
          library={library}
          statuses={[]}
          initial={{ postId: null, caption: '', scheduledLocal: newDay ? `${newDay}T10:00` : '', mediaIds: [], targets: [] }}
        />
      )
    }
  }

  const title = view === 'mes' ? `${MONTHS[month - 1]} ${year}` : `Semana del ${Number(days[0].slice(8))} de ${MONTHS[Number(days[0].slice(5, 7)) - 1]}`
  const count = items.length

  return (
    <div className="space-y-4">
      <PageHeader
        title={<span className="first-letter:uppercase">{title}</span>}
        subtitle={
          <span className="inline-flex items-center gap-1.5">
            {brand ? <><BrandDot color={brand.color} />{brand.name}</> : 'Todas las marcas'}
            {` · ${count} ${count === 1 ? 'publicación' : 'publicaciones'}`}
          </span>
        }
        actions={
          <>
            <div className="flex items-center gap-1">
              <ButtonLink href={href({ dia: step(-1) })} size="sm" aria-label="Anterior"><ChevronLeft aria-hidden /></ButtonLink>
              <ButtonLink href={href({ dia: today })} size="sm">Hoy</ButtonLink>
              <ButtonLink href={href({ dia: step(1) })} size="sm" aria-label="Siguiente"><ChevronRight aria-hidden /></ButtonLink>
            </div>
            <Segmented
              items={[
                { label: 'Mes', href: href({ vista: 'mes' }), active: view === 'mes' },
                { label: 'Semana', href: href({ vista: 'semana' }), active: view === 'semana' },
              ]}
            />
            <ButtonLink href={withModal({ nueva: brandId ?? 'elegir' })} scroll={false} variant="primary"><Plus aria-hidden />Nuevo post</ButtonLink>
          </>
        }
      />
      {/* En celular el sidebar (con el selector de marca) está oculto. */}
      <nav aria-label="Marca" className="flex gap-1.5 overflow-x-auto pb-1 md:hidden">
        <ButtonLink href={href({ marca: '' })} size="sm" variant={brandId ? 'secondary' : 'primary'}>Todas</ButtonLink>
        {brands.map((b) => (
          <ButtonLink key={b.id} href={href({ marca: b.id })} size="sm" variant={brandId === b.id ? 'primary' : 'secondary'}>
            <BrandDot color={b.color} />{b.name}
          </ButtonLink>
        ))}
      </nav>
      <CalendarGrid days={days} items={items} currentMonth={view === 'mes' ? anchor.slice(0, 7) : null} today={today} baseHref={closeHref} newPostBrand={brandId ?? 'elegir'} />
      {modal}
    </div>
  )
}
