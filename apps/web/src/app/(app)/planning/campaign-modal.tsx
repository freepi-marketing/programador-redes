'use client'

import { useCallback, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Flag, Megaphone } from 'lucide-react'
import { Field, Input, Select, Textarea } from '@/components/ui'
import { Modal } from '@/components/ui/modal'
import { CAMPAIGN_STATUS_LABEL, CAMPAIGN_STATUSES, mxn } from '@/lib/planning/constants'
import type { CampaignForm } from '@/lib/planning/form-values'
import type { CampaignContents, TeamMember } from '@/lib/planning/queries'
import { deleteCampaign, saveCampaign } from './actions'
import { checklistPayload, ChecklistEditor, ColorPicker, FieldGroup, FormFooter, Seg, TabBar } from './form-parts'
import { KIND_ICON } from './activity-modal'

type Tab = 'detalles' | 'contenido' | 'notas' | 'pendientes'
const date = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })

export function CampaignModal({ closeHref, initial, brands, team, contents }: {
  closeHref: string
  initial: CampaignForm
  brands: { id: string; name: string }[]
  team: TeamMember[]
  contents: CampaignContents | null
}) {
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [tab, setTab] = useState<Tab>('detalles')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = <K extends keyof CampaignForm>(key: K, value: CampaignForm[K]) => setV((prev) => ({ ...prev, [key]: value }))
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  const finish = () => {
    router.push(closeHref, { scroll: false })
    router.refresh()
  }

  function save() {
    setError(null)
    start(async () => {
      const r = await saveCampaign({ ...v, checklist: checklistPayload(v.checklist) })
      if (r.ok) finish()
      else setError(r.error)
    })
  }
  function remove() {
    if (!v.id || !confirm('¿Borrar esta campaña? Sus publicaciones, actividades y anuncios se quedan, pero sin campaña.')) return
    start(async () => {
      const r = await deleteCampaign(v.id)
      if (r.ok) finish()
      else setError(r.error)
    })
  }

  const tabs: [Tab, string][] = [['detalles', 'Detalles'], ...(contents ? [['contenido', 'Contenido'] as [Tab, string]] : []), ['notas', 'Notas'], ['pendientes', `Pendientes · ${v.checklist.filter((i) => i.done).length} de ${v.checklist.length}`]]

  return (
    <Modal
      size="md"
      title={v.id ? 'Editar campaña' : 'Nueva campaña'}
      onClose={close}
      header={
        <>
          <Flag className="size-4 text-primary-text" aria-hidden />
          <h2 className="truncate text-section text-fg">{v.id ? v.name || 'Campaña' : 'Nueva campaña'}</h2>
        </>
      }
    >
      <TabBar<Tab> tabs={tabs} value={tab} onChange={setTab} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {tab === 'detalles' && (
          <>
            <Field label="Nombre">
              <Input value={v.name} onChange={(e) => set('name', e.target.value)} placeholder="Ej. Buen Fin Freeleads" autoFocus maxLength={80} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Marca">
                <Select value={v.brandId} onChange={(e) => set('brandId', e.target.value)}>
                  <option value="">Elige una marca</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
              <Field label="Inicio">
                <Input type="date" value={v.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
              </Field>
              <Field label="Fin">
                <Input type="date" value={v.endsOn} min={v.startsOn} onChange={(e) => set('endsOn', e.target.value)} />
              </Field>
            </div>
            <Field label="Objetivo">
              <Textarea rows={3} value={v.objective} onChange={(e) => set('objective', e.target.value)} placeholder="¿Qué quieres lograr? Ej. 40 citas agendadas" maxLength={500} />
            </Field>
            <Field label="Presupuesto (MXN, opcional)">
              <Input inputMode="decimal" value={v.budget} onChange={(e) => set('budget', e.target.value)} placeholder="5000" />
            </Field>
            <FieldGroup label="Estado">
              <Seg label="Estado" options={CAMPAIGN_STATUSES} labels={CAMPAIGN_STATUS_LABEL} value={v.status} onChange={(s) => set('status', s)} />
            </FieldGroup>
            <FieldGroup label="Color">
              <ColorPicker value={v.color} onChange={(c) => set('color', c)} />
            </FieldGroup>
          </>
        )}
        {tab === 'contenido' && contents && (
          <div className="space-y-4">
            <section className="space-y-1.5">
              <h3 className="eyebrow">Publicaciones · {contents.posts.length}</h3>
              {contents.posts.map((p) => (
                <Link key={p.id} href={`/posts/${p.id}`} className="block truncate rounded-ctrl border border-line bg-bg px-3 py-2 text-body text-fg hover:border-line-strong">
                  <span className="font-mono text-meta text-muted">{p.scheduledAt ? date(p.scheduledAt) : 'Sin fecha'}</span> {p.caption || 'Sin texto'}
                </Link>
              ))}
            </section>
            <section className="space-y-1.5">
              <h3 className="eyebrow">Actividades · {contents.activities.length}</h3>
              {contents.activities.map((a) => {
                const Icon = KIND_ICON.junta
                return (
                  <Link key={a.id} href={`${closeHref}&actividad=${a.id}`} scroll={false} className="flex items-center gap-2 rounded-ctrl border border-line bg-bg px-3 py-2 text-body text-fg hover:border-line-strong">
                    <Icon className="size-3.5 text-muted" aria-hidden /><span className="font-mono text-meta text-muted">{date(a.startsAt)}</span> {a.title}
                  </Link>
                )
              })}
            </section>
            <section className="space-y-1.5">
              <h3 className="eyebrow">Anuncios · {contents.ads.length}</h3>
              {contents.ads.map((a) => (
                <Link key={a.id} href={`${closeHref}&anuncio=${a.id}`} scroll={false} className="flex items-center gap-2 rounded-ctrl border border-line bg-bg px-3 py-2 text-body text-fg hover:border-line-strong">
                  <Megaphone className="size-3.5 text-muted" aria-hidden />{a.name}
                  <span className="ml-auto font-mono text-meta text-muted">{mxn(a.budgetMxn)}{a.budgetType === 'daily' ? '/día' : ''}</span>
                </Link>
              ))}
            </section>
          </div>
        )}
        {tab === 'notas' && <Textarea rows={14} value={v.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Idea central, mensajes, ofertas…" aria-label="Notas" />}
        {tab === 'pendientes' && <ChecklistEditor items={v.checklist} onChange={(c) => set('checklist', c)} team={team} />}
      </div>
      <FormFooter error={error} pending={pending} onCancel={close} onSave={save} onDelete={v.id ? remove : undefined} />
    </Modal>
  )
}
