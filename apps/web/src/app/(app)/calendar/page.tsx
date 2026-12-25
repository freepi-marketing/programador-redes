import { redirect } from 'next/navigation'
import { CalendarClock, Check, ChevronLeft, ChevronRight, Flag, Megaphone, Plus, Send } from 'lucide-react'
import { BrandDot, ButtonLink, Segmented } from '@/components/ui'
import { loadAccounts, loadBrands, loadCalendar, loadLibrary, loadPost, postNeedsApproval, storyAssistOf, tiktokOptionsOf, collaboratorsOf, coverMediaIds, coverOf } from '@/lib/posts/queries'
import { LAYER_LABEL, LAYERS, parseLayers, toggleLayer, type Layer } from '@/lib/planning/constants'
import { activityToForm, adToForm, campaignToForm, newActivityForm, newAdForm, newCampaignForm } from '@/lib/planning/form-values'
import { loadActivity, loadAd, loadAdAccountOptions, loadLinkedAds, loadCampaign, loadCampaignOptions, loadPlanning, loadTeam } from '@/lib/planning/queries'
import { notionToken } from '@/lib/notion/config'
import { notionContext } from '@/lib/notion/mapping'
import { isEditable } from '@/lib/posts/status'
import { createClient } from '@/lib/supabase/server'
import { dayKeyInTz, monthGrid, shiftDay, TEAM_TZ, utcToBrandLocal, weekDays } from '@/lib/time'
import { ActivityModal } from '../planning/activity-modal'
import { AdModal } from '../planning/ad-modal'
import { CampaignModal } from '../planning/campaign-modal'
import { BrandPickerModal } from './brand-picker-modal'
import { CalendarGrid } from './calendar-grid'
import { CreateChooserModal } from './create-chooser-modal'
import { NotionImportButton, type NotionBrand } from './notion-import-button'
import { PostModal } from './post-modal'
import { SelectionProvider, SelectToggle } from '@/components/selection'

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

import { requireRole } from '@/lib/auth/server-role'
export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ vista?: string; dia?: string; marca?: string; nueva?: string; editar?: string; fecha?: string; capas?: string; crear?: string; actividad?: string; campana?: string; anuncio?: string }> }) {
  const role = await requireRole(['admin', 'community'])
  const canPublishDirectly = role === 'admin'
  const { vista, dia, marca, nueva, editar, fecha, capas, crear, actividad, campana, anuncio } = await searchParams
  const view = vista === 'semana' ? 'semana' : 'mes'
  const brands = await loadBrands()
  const brand = brands.find((b) => b.id === marca)
  const brandId = brand?.id
  // "Hoy" en la zona de la marca filtrada; sin filtro, la del equipo.
  const tz = brand?.timezone ?? TEAM_TZ
  const today = dayKeyInTz(new Date().toISOString(), tz)
  const anchor = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : today
  const [year, month] = anchor.split('-').map(Number)
  const days = view === 'mes' ? monthGrid(year, month) : weekDays(anchor)
  // Un día de margen a cada lado: las zonas horarias pueden mover una publicación de día.
  const fromIso = `${shiftDay(days[0], -1)}T00:00:00Z`
  const toIso = `${shiftDay(days[days.length - 1], 2)}T00:00:00Z`

  const layers = parseLayers(capas)
  let notionBrands: NotionBrand[] = []
  if (notionToken()) {
    const { data } = await (await createClient()).from('brands').select('id, notion_calendar_id')
    const linked = new Set((data ?? []).filter((b) => b.notion_calendar_id).map((b) => b.id))
    if (linked.size) notionBrands = brands.map((b) => ({ id: b.id, name: b.name, color: b.color, linked: linked.has(b.id) }))
  }
  const [items, planning] = await Promise.all([
    layers.includes('pub') ? loadCalendar(fromIso, toIso, brandId) : Promise.resolve([]),
    loadPlanning({
      fromIso, toIso, fromDay: days[0], toDay: days[days.length - 1], brandId,
      include: { activities: layers.includes('act'), campaigns: layers.includes('camp'), ads: layers.includes('ads') },
    }),
  ])

  const step = (delta: number) => (view === 'mes' ? `${new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 10)}` : shiftDay(anchor, 7 * delta))
  const href = (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ vista: view, dia: anchor, marca: brandId, capas, ...params }).filter(([, v]) => v) as [string, string][])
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
      const [library, campaigns] = await Promise.all([loadLibrary(bundle.brand.id, coverMediaIds(bundle)), loadCampaignOptions(bundle.brand.id)])
      modal = (
        <PostModal
          closeHref={closeHref}
          brand={bundle.brand}
          accounts={bundle.accounts}
          canPublishDirectly={canPublishDirectly}
          library={library}
          campaigns={campaigns}
          statuses={bundle.targets.map((t) => t.status)}
          initial={{
            postId: editar,
            needsApproval: await postNeedsApproval(editar),
            caption: bundle.post.base_caption,
            scheduledLocal: bundle.post.scheduled_at ? utcToBrandLocal(bundle.post.scheduled_at, bundle.brand.timezone) : '',
            campaignId: bundle.post.campaign_id,
            mediaIds: bundle.mediaIds,
            targets: bundle.targets.map((t) => ({ accountId: t.social_account_id, format: t.format, captionOverride: t.caption_override ?? '' })),
            tiktok: tiktokOptionsOf(bundle),
            collaborators: collaboratorsOf(bundle),
            cover: coverOf(bundle),
            storyAssist: storyAssistOf(bundle),
            notion: notionContext(bundle.post),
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
      const [accounts, library, campaigns] = await Promise.all([loadAccounts(newBrand.id), loadLibrary(newBrand.id), loadCampaignOptions(newBrand.id)])
      modal = (
        <PostModal
          closeHref={closeHref}
          brand={newBrand}
          accounts={accounts}
          canPublishDirectly={canPublishDirectly}
          library={library}
          campaigns={campaigns}
          statuses={[]}
          initial={{ postId: null, caption: '', scheduledLocal: newDay ? `${newDay}T10:00` : '', campaignId: null, mediaIds: [], targets: [] }}
        />
      )
    }
  }

  const brandOptions = brands.map((b) => ({ id: b.id, name: b.name }))
  const defaultDay = newDay ?? today
  if (!modal && crear) {
    modal = (
      <CreateChooserModal
        closeHref={closeHref}
        hrefs={{
          post: withModal(newDay ? { nueva: brandId ?? 'elegir', fecha: newDay } : { nueva: brandId ?? 'elegir' }),
          activity: withModal(newDay ? { actividad: 'nueva', fecha: newDay } : { actividad: 'nueva' }),
          campaign: withModal(newDay ? { campana: 'nueva', fecha: newDay } : { campana: 'nueva' }),
          ad: withModal(newDay ? { anuncio: 'nueva', fecha: newDay } : { anuncio: 'nueva' }),
        }}
      />
    )
  } else if (!modal && (actividad || campana || anuncio)) {
    const [team, campaignOptions] = await Promise.all([loadTeam(), loadCampaignOptions()])
    if (actividad) {
      const found = actividad === 'nueva' ? null : await loadActivity(actividad)
      if (actividad === 'nueva' || found) {
        modal = (
          <ActivityModal
            closeHref={closeHref}
            brands={brandOptions}
            campaigns={campaignOptions}
            team={team}
            initial={found ? activityToForm(found.activity, found.checklist, found.tz) : newActivityForm(defaultDay, brandId ?? '')}
          />
        )
      }
    } else if (campana) {
      const found = campana === 'nueva' ? null : await loadCampaign(campana)
      if (campana === 'nueva' || found) {
        modal = (
          <CampaignModal
            closeHref={closeHref}
            brands={brandOptions}
            team={team}
            contents={found?.contents ?? null}
            initial={found ? campaignToForm(found.campaign, found.checklist) : newCampaignForm(defaultDay, brandId ?? '')}
          />
        )
      }
    } else if (anuncio) {
      const [found, adAccounts, linkedAds] = await Promise.all([anuncio === 'nueva' ? null : loadAd(anuncio), loadAdAccountOptions(), loadLinkedAds()])
      const nowIso = new Date().toISOString()
      if (anuncio === 'nueva' || found) {
        modal = (
          <AdModal
            closeHref={closeHref}
            brands={brandOptions}
            campaigns={campaignOptions}
            team={team}
            adAccounts={adAccounts}
            linkedAds={linkedAds}
            results={found?.results ?? null}
            nowIso={nowIso}
            today={dayKeyInTz(nowIso, brands.find((b) => b.id === found?.ad.brand_id)?.timezone ?? TEAM_TZ)}
            initial={found ? adToForm(found.ad, found.checklist) : newAdForm(defaultDay, brandId ?? '')}
          />
        )
      }
    }
  }

  const title = view === 'mes' ? `${MONTHS[month - 1]} ${year}` : `Semana del ${Number(days[0].slice(8))} de ${MONTHS[Number(days[0].slice(5, 7)) - 1]}`
  const count = items.length

  return (
    // El color de la página es el de la marca que se está viendo.
    <SelectionProvider>
    <div className="relative space-y-4" style={{ '--brand': brand?.color ?? 'var(--fl-pink)' } as React.CSSProperties}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-16 -z-10 h-64 md:-inset-x-4"
        style={{
          background: 'radial-gradient(56% 90% at 32% 0%, color-mix(in srgb, var(--brand) 14%, transparent), transparent 72%), radial-gradient(40% 78% at 82% 8%, color-mix(in srgb, var(--fl-blue) 8%, transparent), transparent 72%)',
          maskImage: 'linear-gradient(to right, transparent 0%, black 16%, black 86%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 16%, black 86%, transparent 100%)',
        }}
      />
      <header className="relative flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow inline-flex items-center gap-1.5">
            {brand ? <><BrandDot color={brand.color} />{brand.name}</> : 'Todas las marcas'}
            {/* Con la capa de publicaciones apagada no se cargan: no son "0". */}
            {layers.includes('pub') && ` · ${count} ${count === 1 ? 'publicación' : 'publicaciones'}`}
          </p>
          <h1 className="mt-1 truncate text-[30px] font-semibold leading-tight tracking-[-0.02em] text-fg first-letter:uppercase sm:text-[36px]">
            {title}<span style={{ color: 'var(--brand)' }}>.</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          <ButtonLink href={withModal({ crear: '1' })} scroll={false} variant="primary"><Plus aria-hidden />Nuevo</ButtonLink>
        </div>
      </header>
      {/* En celular el sidebar (con el selector de marca) está oculto. */}
      <nav aria-label="Marca" className="relative flex gap-1.5 overflow-x-auto pb-1 md:hidden">
        <ButtonLink href={href({ marca: '' })} size="sm" variant={brandId ? 'secondary' : 'primary'}>Todas</ButtonLink>
        {brands.map((b) => (
          <ButtonLink key={b.id} href={href({ marca: b.id })} size="sm" variant={brandId === b.id ? 'primary' : 'secondary'}>
            <BrandDot color={b.color} />{b.name}
          </ButtonLink>
        ))}
      </nav>
      <div className="relative flex flex-wrap items-center justify-between gap-2">
      {/* Prendida: rosa suave con palomita. Apagada: gris tenue. Así se distingue aunque estén todas prendidas. */}
      <nav aria-label="Capas" className="flex flex-wrap gap-1.5">
        {LAYERS.map((layer: Layer) => {
          const Icon = { pub: Send, act: CalendarClock, camp: Flag, ads: Megaphone }[layer]
          const on = layers.includes(layer)
          return (
            <ButtonLink
              key={layer}
              href={href({ capas: toggleLayer(layers, layer) })}
              size="sm"
              variant="secondary"
              aria-pressed={on}
              title={on ? `Ocultar ${LAYER_LABEL[layer].toLowerCase()}` : `Mostrar ${LAYER_LABEL[layer].toLowerCase()}`}
              className={on ? 'border-pink/50 bg-primary-soft text-primary-text hover:bg-primary-soft hover:text-primary-text' : 'border-dashed text-muted opacity-70 hover:opacity-100'}
            >
              {on ? <Check aria-hidden /> : <Icon aria-hidden />}{LAYER_LABEL[layer]}
            </ButtonLink>
          )
        })}
      </nav>
      <span className="ml-auto"><SelectToggle /></span>
      {notionBrands.length > 0 && <NotionImportButton key={brandId ?? 'todas'} brands={notionBrands} brandId={brandId ?? null} month={anchor.slice(0, 7)} />}
      </div>
      <div className="relative"><CalendarGrid days={days} items={items} currentMonth={view === 'mes' ? anchor.slice(0, 7) : null} today={today} baseHref={closeHref} planning={planning} weekHref={href({ vista: 'semana', dia: '__DIA__' })} /></div>
      {modal}
    </div>
    </SelectionProvider>
  )
}
