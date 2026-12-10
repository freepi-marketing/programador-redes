'use client'

import { useCallback, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckSquare, Users, Video } from 'lucide-react'
import { Button, Field, Input, Select, Textarea, useConfirm } from '@/components/ui'
import { Modal } from '@/components/ui/modal'
import { ACTIVITY_KIND_LABEL, ACTIVITY_KINDS, RECURRENCE_LABEL, RECURRENCES, type ActivityKind } from '@/lib/planning/constants'
import type { ActivityForm } from '@/lib/planning/form-values'
import type { CampaignOption, TeamMember } from '@/lib/planning/queries'
import { addMinutesToTime } from '@/lib/planning/times'
import { deleteActivity, saveActivity } from './actions'
import { AssigneePicker, checklistPayload, ChecklistEditor, ColorPicker, FieldGroup, FormFooter, Seg, TabBar } from './form-parts'

export const KIND_ICON: Record<ActivityKind, typeof Users> = { junta: Users, grabacion: Video, tarea: CheckSquare }
type Tab = 'detalles' | 'notas' | 'pendientes'

export function ActivityModal({ closeHref, initial, brands, campaigns, team }: {
  closeHref: string
  initial: ActivityForm
  brands: { id: string; name: string }[]
  campaigns: CampaignOption[]
  team: TeamMember[]
}) {
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [tab, setTab] = useState<Tab>('detalles')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = <K extends keyof ActivityForm>(key: K, value: ActivityForm[K]) => setV((prev) => ({ ...prev, [key]: value }))
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  const finish = () => {
    router.push(closeHref, { scroll: false })
    router.refresh()
  }
  const Icon = KIND_ICON[v.kind]
  const doneCount = v.checklist.filter((i) => i.done).length

  function save() {
    setError(null)
    start(async () => {
      const r = await saveActivity({ ...v, checklist: checklistPayload(v.checklist) })
      if (r.ok) return finish()
      setError(r.error)
      // Ya quedó creado: el siguiente intento lo edita en vez de duplicarlo.
      if (r.id && !v.id) set('id', r.id)
    })
  }
  const { confirm } = useConfirm()
  async function remove() {
    if (!v.id) return
    const ok = await confirm({
      title: v.recurrence === 'none' ? '¿Borrar actividad?' : '¿Borrar toda la serie?',
      message: v.recurrence === 'none' ? 'Se eliminará esta actividad de la planeación.' : 'Esta actividad se repite: se borrará la serie completa.',
      details: v.title ? [{ label: 'Actividad', value: v.title }] : undefined,
      confirmLabel: 'Borrar actividad',
      tone: 'danger',
    })
    if (!ok) return
    start(async () => {
      const r = await deleteActivity(v.id!)
      if (r.ok) finish()
      else setError(r.error)
    })
  }

  return (
    <Modal
      size="md"
      title={v.id ? 'Editar actividad' : 'Nueva actividad'}
      onClose={close}
      header={
        <>
          <Icon className="size-4 text-info-text" aria-hidden />
          <h2 className="truncate text-section text-fg">{v.id ? v.title || 'Actividad' : 'Nueva actividad'}</h2>
        </>
      }
    >
      <TabBar<Tab> tabs={[['detalles', 'Detalles'], ['notas', 'Notas'], ['pendientes', `Pendientes · ${doneCount} de ${v.checklist.length}`]]} value={tab} onChange={setTab} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {tab === 'detalles' && (
          <>
            <Field label="Título">
              <Input value={v.title} onChange={(e) => set('title', e.target.value)} placeholder="Ej. Grabación con cliente" autoFocus maxLength={120} />
            </Field>
            <FieldGroup label="Tipo">
              <Seg label="Tipo" options={ACTIVITY_KINDS} labels={ACTIVITY_KIND_LABEL} value={v.kind} onChange={(k) => set('kind', k)} />
            </FieldGroup>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Fecha">
                <Input type="date" value={v.date} onChange={(e) => set('date', e.target.value)} />
              </Field>
              {!v.allDay && (
                <>
                  <Field label="Inicio">
                    <Input type="time" value={v.startTime} onChange={(e) => set('startTime', e.target.value)} />
                  </Field>
                  <Field label="Fin">
                    <Input type="time" value={v.endTime} onChange={(e) => set('endTime', e.target.value)} />
                  </Field>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!v.allDay && [30, 60, 120].map((m) => (
                <Button key={m} size="sm" variant="ghost" onClick={() => set('endTime', addMinutesToTime(v.startTime, m))}>
                  {m < 60 ? `${m} min` : `${m / 60} h`}
                </Button>
              ))}
              <label className="ml-auto flex items-center gap-2 text-body text-fg-2">
                <input type="checkbox" className="size-4 accent-pink" checked={v.allDay} onChange={(e) => set('allDay', e.target.checked)} />
                Todo el día
              </label>
            </div>
            <FieldGroup label="Repetir">
              <Seg label="Repetir" options={RECURRENCES} labels={RECURRENCE_LABEL} value={v.recurrence} onChange={(r) => set('recurrence', r)} />
            </FieldGroup>
            {v.recurrence !== 'none' && (
              <Field label="Hasta (opcional)" hint="Sin fecha, se repite indefinidamente.">
                <Input type="date" value={v.recurrenceUntil} min={v.date} onChange={(e) => set('recurrenceUntil', e.target.value)} />
              </Field>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Marca (opcional)">
                <Select value={v.brandId} onChange={(e) => setV((prev) => ({ ...prev, brandId: e.target.value, campaignId: '' }))}>
                  <option value="">Ninguna — actividad general</option>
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
            <Field label="Lugar o link (opcional)">
              <Input value={v.location} onChange={(e) => set('location', e.target.value)} placeholder="Oficina, Meet, dirección…" maxLength={500} />
            </Field>
            <FieldGroup label="Color">
              <ColorPicker value={v.color} onChange={(c) => set('color', c)} />
            </FieldGroup>
            <FieldGroup label="Responsables">
              <AssigneePicker team={team} value={v.assignees} onChange={(a) => set('assignees', a)} />
            </FieldGroup>
          </>
        )}
        {tab === 'notas' && <Textarea rows={14} value={v.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Agenda, acuerdos, ideas…" aria-label="Notas" />}
        {tab === 'pendientes' && <ChecklistEditor items={v.checklist} onChange={(c) => set('checklist', c)} team={team} />}
      </div>
      <FormFooter error={error} pending={pending} onCancel={close} onSave={save} onDelete={v.id ? remove : undefined} />
    </Modal>
  )
}
