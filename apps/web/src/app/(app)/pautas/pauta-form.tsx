'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Download, Save, Trash2 } from 'lucide-react'
import { Button, Card, Field, Input, Notice, Select, useConfirm } from '@/components/ui'
import { suggestedBudget } from '@/lib/pautas/calc'
import { guessBrand } from '@/lib/pautas/from-meta'
import type { CampaignChoice } from '@/lib/pautas/queries'
import { exactMoney } from '@/lib/planning/spend'
import { cn } from '@/lib/ui/cn'
import { deletePauta, importFromMeta, savePauta, type PautaInput } from './actions'

export interface FormInitial {
  id: string | null
  brandId: string
  name: string
  platform: 'meta' | 'google'
  internal: boolean
  price: string
  commissionPct: string
  budget: string
  startsOn: string
  endsOn: string
  manualCost: string
  cancelled: boolean
  paid: boolean
  paidOn: string
  campaigns: { account: string; campaign: string }[]
}

const toNumber = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[$,\s]/g, '')))
const sameLink = (a: { account: string; campaign: string }, b: { account: string; campaign: string }) => a.account === b.account && a.campaign === b.campaign

/** Crear o editar una pauta. El saldo es el del cliente sin contar esta pauta. */
export function PautaForm({ initial, brands, balances, choices }: {
  initial: FormInitial
  brands: { id: string; name: string; internal: boolean }[]
  balances: Record<string, number>
  choices: CampaignChoice[]
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [f, setF] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [pick, setPick] = useState('')
  const [imported, setImported] = useState<string | null>(null)
  // Con el presupuesto ya conocido (traído de Meta), el % sale solo del precio hasta que se escriba a mano.
  const [pctAuto, setPctAuto] = useState(false)
  const set = <K extends keyof FormInitial>(k: K, v: FormInitial[K]) => setF((prev) => withAutoPct({ ...prev, [k]: v }))
  function withAutoPct(next: FormInitial, auto = pctAuto): FormInitial {
    const price = toNumber(next.price)
    const budget = toNumber(next.budget)
    if (!auto || next.internal || price === null || budget === null || !Number.isFinite(price) || !Number.isFinite(budget) || price <= 0) return next
    return { ...next, commissionPct: String(Math.round(((price - budget) / price) * 10000) / 100) }
  }

  const balance = f.brandId && !f.internal ? balances[f.brandId] ?? 0 : 0
  const price = toNumber(f.price)
  const pct = toNumber(f.commissionPct)
  const suggestion = price !== null && Number.isFinite(price) ? suggestedBudget(price, f.internal ? null : pct, balance) : null
  const [showAll, setShowAll] = useState(false)
  // Una cuenta puede ser de varias marcas: se esconden las campañas cuyo nombre es claramente de otra.
  const linked = (c: CampaignChoice) => f.campaigns.some((l) => sameLink(l, c))
  const ofAccounts = choices.filter((c) => c.brandIds.includes(f.brandId) || linked(c))
  const ofBrand = showAll ? ofAccounts : ofAccounts.filter((c) => linked(c) || [null, f.brandId].includes(guessBrand(c.name, brands, c.brandIds)))
  const hidden = ofAccounts.length - ofBrand.length

  function submit() {
    const input: PautaInput = {
      id: f.id, brandId: f.brandId, name: f.name, platform: f.platform, internal: f.internal, price: price ?? Number.NaN,
      commissionPct: f.internal ? null : pct, budget: toNumber(f.budget), startsOn: f.startsOn, endsOn: f.endsOn || null,
      manualCost: toNumber(f.manualCost), cancelled: f.cancelled, paid: f.paid, paidOn: f.paidOn || null, campaigns: f.campaigns,
    }
    setError(null)
    startTransition(async () => {
      const result = await savePauta(input)
      if (!result.ok) return setError(result.error)
      router.push('/pautas')
      router.refresh()
    })
  }

  /** Llena nombre, fechas, presupuesto, campaña y marca desde Meta. El precio y el % siguen siendo a mano. */
  function bringFromMeta() {
    const choice = choices.find((c) => `${c.account}:${c.campaign}` === pick)
    if (!choice) return
    setError(null)
    setImported(null)
    startTransition(async () => {
      const result = await importFromMeta(choice.account, choice.campaign)
      if (!result.ok) return setError(result.error)
      const { pauta } = result
      // Presupuesto final: el total de Meta, o lo gastado si la campaña ya no corre.
      const finalBudget = pauta.budget ?? (!choice.running && pauta.spend !== null ? pauta.spend : null)
      const link = { account: result.account, campaign: result.campaign }
      const brandId = f.brandId || guessBrand(pauta.name, brands, choice.brandIds) || ''
      setPctAuto(finalBudget !== null)
      setF((prev) => withAutoPct({
        ...prev,
        platform: 'meta',
        brandId,
        internal: prev.id || prev.brandId ? prev.internal : brands.find((b) => b.id === brandId)?.internal ?? false,
        name: pauta.name,
        startsOn: pauta.startsOn ?? prev.startsOn,
        endsOn: pauta.endsOn ?? '',
        budget: finalBudget !== null ? String(finalBudget) : prev.budget,
        campaigns: prev.campaigns.some((l) => sameLink(l, link)) ? prev.campaigns : [...prev.campaigns, link],
      }, finalBudget !== null))
      setImported([
        `Listo: se llenó con "${pauta.name}".`,
        pauta.spend !== null ? `Meta lleva gastado ${exactMoney(pauta.spend, 'MXN')} en total.` : null,
        finalBudget !== null
          ? `Presupuesto: ${exactMoney(finalBudget, 'MXN')} (${pauta.budget !== null ? 'el total en Meta' : 'lo gastado, porque ya no corre'}). Escribe el precio y la comisión se calcula sola.`
          : `${pauta.daily !== null ? `En Meta va con ${exactMoney(pauta.daily, 'MXN')} diarios y sin total. ` : ''}Escribe el precio y el %: el presupuesto sale de ahí.`,
        brandId ? null : 'No se pudo saber la marca por el nombre: elígela.',
      ].filter(Boolean).join(' '))
    })
  }

  const { confirm } = useConfirm()
  async function remove() {
    if (!f.id) return
    const ok = await confirm({
      title: '¿Eliminar pauta?',
      message: 'Se borrará del registro de Pautas y no se puede deshacer (no toca campañas en Meta).',
      details: f.name ? [{ label: 'Pauta', value: f.name }] : undefined,
      confirmLabel: 'Eliminar pauta',
      tone: 'danger',
    })
    if (!ok) return
    startTransition(async () => {
      const result = await deletePauta(f.id!)
      if (!result.ok) return setError(result.error ?? 'No se pudo eliminar.')
      router.push('/pautas')
      router.refresh()
    })
  }

  return (
    <Card className="space-y-5 p-4">
      {choices.length > 0 && (
        <section className="space-y-2 rounded-row border border-line bg-bg p-3" aria-label="Traer de Meta">
          <h3 className="eyebrow">Traer de Meta</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Select inline className="min-w-0 max-w-full flex-1" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Campaña de Meta">
              <option value="">Elige una campaña</option>
              {choices.map((c) => <option key={`${c.account}:${c.campaign}`} value={`${c.account}:${c.campaign}`}>{c.running ? '● ' : ''}{c.name}</option>)}
            </Select>
            <Button size="sm" disabled={!pick || pending} onClick={bringFromMeta}><Download aria-hidden />Traer</Button>
          </div>
          <p className="text-meta text-muted">{imported ?? 'Llena el nombre, las fechas, el presupuesto y la campaña ligada. Las que están corriendo tienen ●.'}</p>
        </section>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Marca">
          <Select
            value={f.brandId}
            onChange={(e) => {
              const brand = brands.find((b) => b.id === e.target.value)
              setF((prev) => ({ ...prev, brandId: e.target.value, internal: prev.id ? prev.internal : brand?.internal ?? false }))
            }}
          >
            <option value="">Elige la marca</option>
            {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </Field>
        <Field label="Nombre de la pauta">
          <Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="SEAL - VISAS - NOV" />
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="space-y-1.5">
          <span className="eyebrow block">Plataforma</span>
          <div className="inline-flex rounded-ctrl border border-line bg-bg p-0.5" role="radiogroup" aria-label="Plataforma">
            {(['meta', 'google'] as const).map((p) => (
              <button key={p} type="button" role="radio" aria-checked={f.platform === p} onClick={() => set('platform', p)} className={cn('rounded-[6px] px-3 py-1 text-control', f.platform === p ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg')}>
                {p === 'meta' ? 'Meta' : 'Google'}
              </button>
            ))}
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-body text-fg">
          <input type="checkbox" className="size-4 accent-pink" checked={f.internal} onChange={(e) => set('internal', e.target.checked)} />
          Gasto interno (sin comisión ni saldo)
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={f.internal ? 'Monto planeado' : 'Precio del servicio'} hint={f.internal ? undefined : 'Lo que se le cobra al cliente.'}>
          <Input inputMode="decimal" value={f.price} onChange={(e) => set('price', e.target.value)} placeholder="2000" />
        </Field>
        {!f.internal && (
          <Field label="% de comisión" hint={price !== null && pct !== null ? `${exactMoney(Math.round(price * pct) / 100, 'MXN')} de comisión${pctAuto ? ' (precio − presupuesto)' : ' objetivo'}` : undefined}>
            <Input inputMode="decimal" value={f.commissionPct} onChange={(e) => { setPctAuto(false); setF((prev) => ({ ...prev, commissionPct: e.target.value })) }} placeholder="20" />
          </Field>
        )}
        <Field
          label="Presupuesto para la plataforma"
          hint={pctAuto ? 'Viene de Meta; si lo cambias, la comisión se recalcula.' : suggestion !== null ? (
            <span>
              Sugerido {exactMoney(suggestion, 'MXN')}
              {!f.internal && balance !== 0 && <> (incluye {balance > 0 ? 'saldo a favor' : 'lo que se pasó'}: {exactMoney(balance, 'MXN')})</>}
              {' · '}
              <button type="button" className="text-pink hover:underline" onClick={() => set('budget', String(suggestion))}>Usar</button>
            </span>
          ) : undefined}
        >
          <Input inputMode="decimal" value={f.budget} onChange={(e) => set('budget', e.target.value)} placeholder={suggestion !== null ? String(suggestion) : ''} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Inicio">
          <Input type="date" value={f.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
        </Field>
        <Field label="Fin (opcional)">
          <Input type="date" value={f.endsOn} onChange={(e) => set('endsOn', e.target.value)} />
        </Field>
        <Field label={f.platform === 'google' ? 'Costo en Google' : 'Costo manual (opcional)'} hint={f.platform === 'google' ? 'Lo que cobró Google; se escribe a mano.' : 'Solo si no hay campañas ligadas: manda sobre lo de Meta.'}>
          <Input inputMode="decimal" value={f.manualCost} onChange={(e) => set('manualCost', e.target.value)} />
        </Field>
      </div>

      {f.platform === 'meta' && (
        <section className="space-y-2">
          <h3 className="eyebrow">Campañas de Meta</h3>
          {!f.brandId ? (
            <p className="text-meta text-muted">Elige la marca para ver sus campañas.</p>
          ) : ofBrand.length === 0 ? (
            <p className="text-meta text-muted">Esta marca no tiene campañas leídas en Meta. Puedes escribir el costo a mano.</p>
          ) : (
            <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-row border border-line bg-bg">
              {ofBrand.map((c) => {
                const on = f.campaigns.some((l) => sameLink(l, c))
                return (
                  <li key={`${c.account}:${c.campaign}`}>
                    <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-body text-fg hover:bg-line/30">
                      <input
                        type="checkbox"
                        className="size-4 accent-pink"
                        checked={on}
                        onChange={() => set('campaigns', on ? f.campaigns.filter((l) => !sameLink(l, c)) : [...f.campaigns, { account: c.account, campaign: c.campaign }])}
                      />
                      <span className="min-w-0 flex-1 break-words">{c.name}</span>
                      <span className="shrink-0 text-meta text-muted">{c.running ? 'Corriendo' : 'Detenida'} · {c.accountName}</span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="text-meta text-muted">
            El costo es lo que gastaron estas campañas entre el inicio y el fin (o hoy).
            {(hidden > 0 || showAll) && (
              <> <button type="button" className="text-pink hover:underline" onClick={() => setShowAll(!showAll)}>{showAll ? 'Solo las de esta marca' : `Ver ${hidden} de otras marcas`}</button></>
            )}
          </p>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {!f.internal && (
          <>
            <label className="inline-flex items-center gap-2 text-body text-fg">
              <input type="checkbox" className="size-4 accent-pink" checked={f.paid} onChange={(e) => set('paid', e.target.checked)} />
              El cliente ya pagó
            </label>
            {f.paid && <Input inline type="date" value={f.paidOn} onChange={(e) => set('paidOn', e.target.value)} aria-label="Fecha de pago" />}
          </>
        )}
        <label className="inline-flex items-center gap-2 text-body text-fg">
          <input type="checkbox" className="size-4 accent-pink" checked={f.cancelled} onChange={(e) => set('cancelled', e.target.checked)} />
          Cancelada
        </label>
      </div>

      {error && <Notice>{error}</Notice>}
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {f.id && <Button variant="ghost" disabled={pending} onClick={remove}><Trash2 aria-hidden />Eliminar</Button>}
        <Button variant="primary" className="ml-auto" disabled={pending} onClick={submit}><Save aria-hidden />{pending ? 'Guardando…' : 'Guardar'}</Button>
      </div>
    </Card>
  )
}
