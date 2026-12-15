'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, Code2, Eye, FileText, Mail, RefreshCw } from 'lucide-react'
import type { BrevoContactList, BrevoSender } from '@programador/publishers'
import { Badge, BrandDot, Button, Card, Field, Input, Notice, Select, Textarea, useConfirm } from '@/components/ui'
import { buildCleanEmailHtml, normalizeRawEmailHtml } from '@/lib/brevo/html'
import { cn } from '@/lib/ui/cn'
import { fetchBrevoOptionsAction, saveEmailCampaignAction } from './actions'

export interface BrandWithBrevo {
  id: string
  name: string
  color: string
  timezone: string
  accountName: string
}

const fmtNum = new Intl.NumberFormat('es-MX')

function defaultScheduleLocal(): string {
  const d = new Date(Date.now() + 2 * 3600_000)
  d.setMinutes(0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`
}

export function EmailComposer({
  brands,
  initialBrandId,
  initialSenders,
  initialLists,
  initialError,
}: {
  brands: BrandWithBrevo[]
  initialBrandId: string
  initialSenders: BrevoSender[]
  initialLists: BrevoContactList[]
  initialError: string | null
}) {
  const router = useRouter()
  const { confirm } = useConfirm()
  const [brandId, setBrandId] = useState(initialBrandId)
  const [senders, setSenders] = useState<BrevoSender[]>(initialSenders)
  const [lists, setLists] = useState<BrevoContactList[]>(initialLists)
  const [loadError, setLoadError] = useState<string | null>(initialError)
  const [loadingOpts, startLoadOpts] = useTransition()
  const [saving, startSave] = useTransition()

  const brand = brands.find((b) => b.id === brandId) ?? brands[0]!

  const [mode, setMode] = useState<'clean' | 'html'>('clean')
  const [name, setName] = useState('')
  const [subject, setSubject] = useState('')
  const [previewText, setPreviewText] = useState('')
  const [senderEmail, setSenderEmail] = useState(initialSenders[0]?.email ?? '')
  const [selectedLists, setSelectedLists] = useState<number[]>([])
  const [heading, setHeading] = useState('')
  const [bodyText, setBodyText] = useState('')
  const [ctaLabel, setCtaLabel] = useState('')
  const [ctaUrl, setCtaUrl] = useState('')
  const [footerNote, setFooterNote] = useState('')
  const [rawHtml, setRawHtml] = useState('')
  const [scheduledLocal, setScheduledLocal] = useState(defaultScheduleLocal)
  const [testEmail, setTestEmail] = useState('')
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)

  const selectedSender = senders.find((s) => s.email === senderEmail) ?? senders[0]

  const htmlPreview = useMemo(() => {
    if (mode === 'html') return normalizeRawEmailHtml(rawHtml || '<p style="color:#6b7280">Pega aquí tu HTML…</p>')
    return buildCleanEmailHtml({
      brandName: brand.name,
      brandColor: brand.color,
      heading,
      bodyText,
      ctaLabel,
      ctaUrl,
      footerNote,
    })
  }, [mode, rawHtml, brand.name, brand.color, heading, bodyText, ctaLabel, ctaUrl, footerNote])

  function onBrandChange(nextId: string) {
    setBrandId(nextId)
    setSelectedLists([])
    setFeedback(null)
    setLoadError(null)
    startLoadOpts(async () => {
      const res = await fetchBrevoOptionsAction(nextId)
      if (!res.ok) {
        setLoadError(res.error)
        setSenders([])
        setLists([])
        setSenderEmail('')
      } else {
        setSenders(res.senders)
        setLists(res.lists)
        setSenderEmail(res.senders[0]?.email ?? '')
      }
    })
  }

  function toggleList(id: number) {
    setSelectedLists((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function submit(intent: 'draft' | 'schedule') {
    setFeedback(null)
    if (!selectedSender) {
      setFeedback({ tone: 'error', text: 'No hay un remitente verificado seleccionado en Brevo.' })
      return
    }
    if (intent === 'schedule') {
      if (selectedLists.length === 0) {
        setFeedback({ tone: 'error', text: 'Elige al menos una lista de contactos para programar.' })
        return
      }
      const listNames = lists
        .filter((l) => selectedLists.includes(l.id))
        .map((l) => `${l.name} (${fmtNum.format(l.totalSubscribers)})`)
        .join(', ')
      const ok = await confirm({
        title: '¿Programar campaña en Brevo?',
        message: 'Se programará directamente en tu cuenta de Brevo para enviarse en la fecha indicada.',
        details: [
          { label: 'Marca', value: brand.name },
          { label: 'Campaña', value: name.trim() || '(sin nombre)' },
          { label: 'Asunto', value: subject.trim() || '(sin asunto)' },
          { label: 'Remitente', value: `${selectedSender.name} <${selectedSender.email}>` },
          { label: 'Listas', value: listNames },
          { label: 'Fecha y hora', value: `${scheduledLocal.replace('T', ' ')} (${brand.timezone})` },
        ],
        confirmLabel: 'Programar en Brevo',
      })
      if (!ok) return
    }

    startSave(async () => {
      const res = await saveEmailCampaignAction({
        brandId: brand.id,
        brandName: brand.name,
        brandColor: brand.color,
        brandTimezone: brand.timezone,
        mode,
        name,
        subject,
        previewText,
        senderName: selectedSender.name,
        senderEmail: selectedSender.email,
        listIds: selectedLists,
        heading,
        bodyText,
        ctaLabel,
        ctaUrl,
        footerNote,
        rawHtml,
        intent,
        scheduledLocal,
        testEmail,
      })
      if (!res.ok) {
        setFeedback({ tone: 'error', text: res.error })
        return
      }
      const extra = res.testSent ? ` También enviamos prueba a ${testEmail.trim()}.` : ''
      setFeedback({
        tone: 'success',
        text:
          res.status === 'queued'
            ? `Campaña #${res.externalId} programada en Brevo.${extra}`
            : `Borrador #${res.externalId} guardado en Brevo.${extra}`,
      })
      setTimeout(() => router.push('/estadisticas/email'), 1200)
    })
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start">
      <Card className="space-y-5 rounded-[22px] p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Marca (cuenta de Brevo)">
            <Select value={brandId} onChange={(e) => onBrandChange(e.target.value)} disabled={loadingOpts || saving}>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} · {b.accountName}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Remitente verificado">
            <Select
              value={senderEmail}
              onChange={(e) => setSenderEmail(e.target.value)}
              disabled={loadingOpts || saving || senders.length === 0}
            >
              {senders.length === 0 ? (
                <option value="">Sin remitentes activos</option>
              ) : (
                senders.map((s) => (
                  <option key={s.id} value={s.email}>
                    {s.name} ({s.email})
                  </option>
                ))
              )}
            </Select>
          </Field>
        </div>

        {loadError && <Notice>{loadError}</Notice>}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre interno de la campaña" hint="Solo visible en Planner y Brevo.">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Newsletter Enero 2027"
              disabled={saving}
            />
          </Field>
          <Field label="Asunto del correo" hint="Lo primero que ve tu audiencia.">
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ej. Novedades y fechas de enero"
              disabled={saving}
            />
          </Field>
        </div>

        <Field label="Texto de vista previa (opcional)" hint="Aparece junto al asunto en Gmail / Apple Mail.">
          <Input
            value={previewText}
            onChange={(e) => setPreviewText(e.target.value)}
            placeholder="Resumen corto de una línea…"
            disabled={saving}
          />
        </Field>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-meta font-medium text-fg">Listas de destinatarios</span>
            {loadingOpts && <RefreshCw className="size-3.5 animate-spin text-muted" aria-hidden />}
          </div>
          {lists.length === 0 ? (
            <p className="text-meta text-muted">No se encontraron listas de contactos en esta cuenta de Brevo.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {lists.map((l) => {
                const active = selectedLists.includes(l.id)
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => toggleList(l.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-meta transition',
                      active
                        ? 'border-pink/60 bg-primary-soft text-primary-text'
                        : 'border-line bg-surface-2 text-fg-2 hover:border-fg-2/40',
                    )}
                  >
                    <span>{l.name}</span>
                    <span className="font-mono text-badge opacity-75">{fmtNum.format(l.totalSubscribers)}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="space-y-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-meta font-medium text-fg">Contenido del correo</span>
            <div className="inline-flex rounded-full border border-line bg-surface-2 p-0.5 text-badge">
              <button
                type="button"
                onClick={() => setMode('clean')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-3 py-1 transition',
                  mode === 'clean' ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg',
                )}
              >
                <FileText className="size-3.5" aria-hidden />Texto limpio
              </button>
              <button
                type="button"
                onClick={() => setMode('html')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-3 py-1 transition',
                  mode === 'html' ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg',
                )}
              >
                <Code2 className="size-3.5" aria-hidden />HTML directo
              </button>
            </div>
          </div>

          {mode === 'clean' ? (
            <div className="space-y-3">
              <Field label="Encabezado (opcional)">
                <Input
                  value={heading}
                  onChange={(e) => setHeading(e.target.value)}
                  placeholder="Título grande al inicio del correo"
                  disabled={saving}
                />
              </Field>
              <Field
                label="Cuerpo del correo"
                hint="Separa párrafos con una línea vacía. Soporta **negritas** y [enlaces](https://…)."
              >
                <Textarea
                  rows={8}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  placeholder={'Hola,\n\nTe compartimos las novedades de este mes...\n\nSaludos,\nEquipo Freepi'}
                  disabled={saving}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Texto del botón (opcional)">
                  <Input
                    value={ctaLabel}
                    onChange={(e) => setCtaLabel(e.target.value)}
                    placeholder="Ej. Ver detalles"
                    disabled={saving}
                  />
                </Field>
                <Field label="Enlace del botón (opcional)">
                  <Input
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    placeholder="https://freepi.io/..."
                    disabled={saving}
                  />
                </Field>
              </div>
              <Field label="Nota al pie (opcional)">
                <Input
                  value={footerNote}
                  onChange={(e) => setFooterNote(e.target.value)}
                  placeholder="Ej. Freepi · Ciudad de México"
                  disabled={saving}
                />
              </Field>
            </div>
          ) : (
            <Field label="HTML del correo" hint="Incluye {{ unsubscribe }} si usas un documento completo.">
              <Textarea
                rows={12}
                className="font-mono text-meta"
                value={rawHtml}
                onChange={(e) => setRawHtml(e.target.value)}
                placeholder="<h2>Hola</h2><p>Escribe o pega tu HTML aquí...</p>"
                disabled={saving}
              />
            </Field>
          )}
        </div>

        <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
          <Field label={`Fecha y hora para programar (${brand.timezone})`} hint="Solo se usa al pulsar Programar campaña.">
            <Input
              type="datetime-local"
              value={scheduledLocal}
              onChange={(e) => setScheduledLocal(e.target.value)}
              disabled={saving}
            />
          </Field>
          <Field label="Enviar correo de prueba a (opcional)" hint="Te llega una copia al crear la campaña.">
            <Input
              type="email"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              placeholder="tu@correo.com"
              disabled={saving}
            />
          </Field>
        </div>

        {feedback && <Notice tone={feedback.tone === 'success' ? 'success' : undefined}>{feedback.text}</Notice>}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button variant="secondary" disabled={saving || loadingOpts} onClick={() => submit('draft')}>
            <Mail aria-hidden />{saving ? 'Guardando…' : 'Guardar borrador en Brevo'}
          </Button>
          <Button variant="primary" disabled={saving || loadingOpts} onClick={() => submit('schedule')}>
            <CalendarClock aria-hidden />{saving ? 'Programando…' : 'Programar campaña'}
          </Button>
        </div>
      </Card>

      <Card className="sticky top-4 space-y-3 rounded-[22px] p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-meta font-medium text-fg">
            <Eye className="size-4 text-primary-text" aria-hidden />
            Vista previa
          </p>
          <Badge tone="neutral" size="xs">
            <BrandDot color={brand.color} />{brand.name}
          </Badge>
        </div>
        <div className="space-y-0.5 rounded-row border border-line bg-surface-2 px-3 py-2 text-meta">
          <p className="truncate text-fg">
            <span className="text-muted">De:</span> {selectedSender ? `${selectedSender.name} <${selectedSender.email}>` : '—'}
          </p>
          <p className="truncate font-medium text-fg">
            <span className="font-normal text-muted">Asunto:</span> {subject.trim() || '(sin asunto)'}
          </p>
          {previewText.trim() && <p className="truncate text-muted">{previewText.trim()}</p>}
        </div>
        <iframe
          title="Vista previa del correo"
          sandbox=""
          srcDoc={htmlPreview}
          className="h-[520px] w-full rounded-[14px] border border-line bg-white"
        />
      </Card>
    </div>
  )
}
