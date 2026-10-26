'use client'

import { useCallback, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink, Megaphone } from 'lucide-react'
import { Field, Input, Select, Textarea } from '@/components/ui'
import { Modal } from '@/components/ui/modal'
import { AD_BUDGET_LABEL, AD_OBJECTIVE_LABEL, AD_OBJECTIVES, AD_STATUS_LABEL, AD_STATUSES, type AdBudgetType } from '@/lib/planning/constants'
import type { AdForm } from '@/lib/planning/form-values'
import type { CampaignOption, TeamMember } from '@/lib/planning/queries'
import { deleteAd, saveAd } from './actions'
import { checklistPayload, ChecklistEditor, FieldGroup, FormFooter, Seg, TabBar } from './form-parts'

type Tab = 'detalles' | 'notas' | 'pendientes'
const BUDGET_TYPES: AdBudgetType[] = ['daily', 'total']

export function AdModal({ closeHref, initial, brands, campaigns, team }: {
  closeHref: string
  initial: AdForm
  brands: { id: string; name: string }[]
  campaigns: CampaignOption[]
  team: TeamMember[]
}) {
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [tab, setTab] = useState<Tab>('detalles')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = <K extends keyof AdForm>(key: K, value: AdForm[K]) => setV((prev) => ({ ...prev, [key]: value }))
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  const finish = () => {
    router.push(closeHref, { scroll: false })
    router.refresh()
  }

  function save() {
    setError(null)
    start(async () => {
      const r = await saveAd({ ...v, checklist: checklistPayload(v.checklist) })
      if (r.ok) finish()
      else setError(r.error)
    })
  }
  function remove() {
    if (!v.id || !confirm('¿Borrar este anuncio planeado? No se toca nada en Meta.')) return
    start(async () => {
      const r = await deleteAd(v.id)
      if (r.ok) finish()
      else setError(r.error)
    })
  }

  return (
    <Modal
      size="md"
      title={v.id ? 'Editar anuncio' : 'Nuevo anuncio'}
      onClose={close}
      header={
        <>
          <Megaphone className="size-4 text-active-text" aria-hidden />
          <h2 className="truncate text-section text-fg">{v.id ? v.name || 'Anuncio' : 'Nuevo anuncio'}</h2>
        </>
      }
    >
      <TabBar<Tab> tabs={[['detalles', 'Detalles'], ['notas', 'Notas'], ['pendientes', `Pendientes · ${v.checklist.filter((i) => i.done).length} de ${v.checklist.length}`]]} value={tab} onChange={setTab} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {tab === 'detalles' && (
          <>
            <Field label="Nombre">
              <Input value={v.name} onChange={(e) => set('name', e.target.value)} placeholder="Ej. Leads Buen Fin — video Eiryn" autoFocus maxLength={120} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Marca">
                <Select value={v.brandId} onChange={(e) => setV((prev) => ({ ...prev, brandId: e.target.value, campaignId: '' }))}>
                  <option value="">Elige una marca</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
              <Field label="Campaña (opcional)">
                <Select value={v.campaignId} disabled={!v.brandId} onChange={(e) => set('campaignId', e.target.value)}>
                  <option value="">{v.brandId ? 'Sin campaña' : 'Elige primero una marca'}</option>
                  {campaigns.filter((c) => c.brand_id === v.brandId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Objetivo en Meta">
              <Select value={v.objective} onChange={(e) => set('objective', e.target.value as AdForm['objective'])}>
                {AD_OBJECTIVES.map((o) => <option key={o} value={o}>{AD_OBJECTIVE_LABEL[o]}</option>)}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
              <FieldGroup label="Presupuesto">
                <Seg label="Tipo de presupuesto" options={BUDGET_TYPES} labels={AD_BUDGET_LABEL} value={v.budgetType} onChange={(t) => set('budgetType', t)} />
              </FieldGroup>
              <Field label={v.budgetType === 'daily' ? 'MXN por día' : 'MXN en total'}>
                <Input inputMode="decimal" value={v.budget} onChange={(e) => set('budget', e.target.value)} placeholder="300" />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Inicio">
                <Input type="date" value={v.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
              </Field>
              <Field label="Fin (opcional)">
                <Input type="date" value={v.endsOn} min={v.startsOn} onChange={(e) => set('endsOn', e.target.value)} />
              </Field>
            </div>
            <FieldGroup label="Estado">
              <Seg label="Estado" options={AD_STATUSES} labels={AD_STATUS_LABEL} value={v.status} onChange={(s) => set('status', s)} />
            </FieldGroup>
            <Field label="Enlace al Administrador de anuncios (opcional)" hint={v.adsManagerUrl.startsWith('https://') ? <a href={v.adsManagerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-info-text hover:underline">Abrir en Meta<ExternalLink className="size-3" aria-hidden /></a> : undefined}>
              <Input value={v.adsManagerUrl} onChange={(e) => set('adsManagerUrl', e.target.value)} placeholder="https://adsmanager.facebook.com/…" />
            </Field>
          </>
        )}
        {tab === 'notas' && <Textarea rows={14} value={v.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Público, creativos, copys, pruebas A/B…" aria-label="Notas" />}
        {tab === 'pendientes' && <ChecklistEditor items={v.checklist} onChange={(c) => set('checklist', c)} team={team} />}
      </div>
      <FormFooter error={error} pending={pending} onCancel={close} onSave={save} onDelete={v.id ? remove : undefined} />
    </Modal>
  )
}
