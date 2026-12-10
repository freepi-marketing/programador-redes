'use client'

import { useCallback, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Flag, Megaphone } from 'lucide-react'
import { Card, Field, Input, Notice, Select, Textarea, useConfirm } from '@/components/ui'
import { Modal } from '@/components/ui/modal'
import { CAMPAIGN_STATUS_LABEL, CAMPAIGN_STATUSES, mxn } from '@/lib/planning/constants'
import type { CampaignForm } from '@/lib/planning/form-values'
import type { CampaignContents, TeamMember } from '@/lib/planning/queries'
import { costPerResult, money, moneyOrDash, RESULT_LABEL, resultFor, spendShare, sumKnown } from '@/lib/planning/results'
import { formatCount } from '@/lib/stats/summary'
import { deleteCampaign, saveCampaign } from './actions'
import { checklistPayload, ChecklistEditor, ColorPicker, FieldGroup, FormFooter, Seg, TabBar } from './form-parts'
import { KIND_ICON } from './activity-modal'

type Tab = 'detalles' | 'contenido' | 'resultados' | 'notas' | 'pendientes'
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
      title: '¿Borrar campaña?',
      message: 'Sus publicaciones, actividades y anuncios se quedan intactos, pero sin campaña ligada.',
      details: v.name ? [{ label: 'Campaña', value: v.name }] : undefined,
      confirmLabel: 'Borrar campaña',
      tone: 'danger',
    })
    if (!ok) return
    start(async () => {
      const r = await deleteCampaign(v.id!)
      if (r.ok) finish()
      else setError(r.error)
    })
  }

  const tabs: [Tab, string][] = [['detalles', 'Detalles'], ...(contents ? [['contenido', 'Contenido'] as [Tab, string]] : []), ...(contents?.ads.some((a) => a.totals) ? [['resultados', 'Resultados'] as [Tab, string]] : []), ['notas', 'Notas'], ['pendientes', `Pendientes · ${v.checklist.filter((i) => i.done).length} de ${v.checklist.length}`]]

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
        {tab === 'resultados' && contents && (() => {
          const withData = contents.ads.filter((a) => a.totals)
          const currencies = [...new Set(withData.map((a) => a.currency ?? 'MXN'))]
          const spent = sumKnown(withData.map((a) => a.totals!.spend))
          const budget = Number(v.budget) || 0
          const pct = spendShare(spent, budget, currencies.length === 1 ? currencies[0] : null)
          return (
            <div className="space-y-4">
              {currencies.length === 1 ? (
                <Card className="space-y-2 p-3">
                  <p className="eyebrow">Gastado en anuncios ligados</p>
                  <p className="text-stat text-fg">{moneyOrDash(spent, currencies[0])}{budget > 0 && <span className="text-body text-muted"> de {money(budget, 'MXN')}</span>}</p>
                  {pct !== null && (
                    <>
                      <p className="font-mono text-meta text-muted">{pct}%</p>
                      <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Gastado contra presupuesto" aria-valuenow={Math.min(100, pct)} aria-valuemin={0} aria-valuemax={100}>
                        <div className="h-full bg-pink" style={{ width: `${Math.min(100, pct)}%` }} />
                      </div>
                    </>
                  )}
                </Card>
              ) : (
                <Notice tone="active">Los anuncios usan monedas distintas; revisa el gasto de cada uno.</Notice>
              )}
              {currencies.length === 1 && currencies[0] !== 'MXN' && budget > 0 && <Notice tone="active">Los anuncios usan {currencies[0]}; el presupuesto de la campaña está en MXN.</Notice>}
              <ul className="space-y-1.5">
                {withData.map((a) => {
                  const result = resultFor(a.objective, a.totals!)
                  const cpr = costPerResult(a.totals!.spend, result)
                  return (
                    <li key={a.id}>
                      <Link href={`${closeHref}&anuncio=${a.id}`} scroll={false} className="grid grid-cols-[1fr_auto] gap-x-3 rounded-ctrl border border-line bg-bg px-3 py-2 text-body hover:border-line-strong sm:grid-cols-[1fr_auto_auto_auto]">
                        <span className="truncate text-fg">{a.name}</span>
                        <span className="font-mono text-fg">{moneyOrDash(a.totals!.spend, a.currency ?? 'MXN')}</span>
                        <span className="text-meta text-muted">{formatCount(result)} {RESULT_LABEL[a.objective].toLowerCase()}</span>
                        <span className="text-meta text-muted">{cpr === null ? '—' : `${money(cpr, a.currency ?? 'MXN')} c/u`}</span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })()}
        {tab === 'notas' && <Textarea rows={14} value={v.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Idea central, mensajes, ofertas…" aria-label="Notas" />}
        {tab === 'pendientes' && <ChecklistEditor items={v.checklist} onChange={(c) => set('checklist', c)} team={team} />}
      </div>
      <FormFooter error={error} pending={pending} onCancel={close} onSave={save} onDelete={v.id ? remove : undefined} />
    </Modal>
  )
}
