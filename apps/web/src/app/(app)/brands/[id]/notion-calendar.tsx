'use client'

import { useActionState, useState, useTransition } from 'react'
import { ExternalLink, Trash2 } from 'lucide-react'
import { Button, Card, Field, Input, Notice, useConfirm } from '@/components/ui'
import { notionPageUrl } from '@/lib/notion/mapping'
import { linkNotionCalendar, unlinkNotionCalendar, type NotionLinkState } from './notion-actions'

export function NotionCalendar({ brandId, calendarId, configured }: { brandId: string; calendarId: string | null; configured: boolean }) {
  const { confirm } = useConfirm()
  const [state, action, saving] = useActionState<NotionLinkState, FormData>(linkNotionCalendar.bind(null, brandId), {})
  const [removed, setRemoved] = useState<NotionLinkState | null>(null)
  const [removing, startRemove] = useTransition()
  const shown = removed ?? state

  async function remove() {
    const ok = await confirm({
      title: '¿Desligar calendario de Notion?',
      message: 'Los borradores que ya trajiste se quedan intactos en el Planner.',
      confirmLabel: 'Quitar calendario',
      tone: 'danger',
    })
    if (!ok) return
    startRemove(async () => setRemoved(await unlinkNotionCalendar(brandId)))
  }

  return (
    <Card className="space-y-4 rounded-[24px] p-5">
      {calendarId && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a href={notionPageUrl(calendarId)} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1.5 text-body text-fg hover:underline">
            <ExternalLink className="size-3.5 shrink-0" aria-hidden /><span className="truncate font-mono text-meta">{calendarId}</span>
          </a>
          <Button size="sm" variant="danger" onClick={remove} disabled={removing}><Trash2 aria-hidden />Quitar</Button>
        </div>
      )}
      {configured ? (
        <div className="space-y-1.5">
          <form action={action} onSubmit={() => setRemoved(null)} className="flex flex-wrap items-end gap-2">
            <Field label={calendarId ? 'Cambiar calendario' : 'Enlace del calendario'} className="min-w-0 flex-1 basis-64">
              <Input name="calendar" required placeholder="https://www.notion.so/…" autoComplete="off" />
            </Field>
            <Button type="submit" variant="primary" size="lg" disabled={saving}>{saving ? 'Revisando…' : calendarId ? 'Cambiar' : 'Ligar'}</Button>
          </form>
          <p className="text-meta text-muted">Antes, en Notion: menú … del calendario → Conexiones → agrega la integración de Planner.</p>
        </div>
      ) : (
        <Notice tone="active">Falta configurar NOTION_TOKEN en el servidor para ligar un calendario.</Notice>
      )}
      {shown.error && <Notice>{shown.error}</Notice>}
      {shown.message && <Notice tone="success">{shown.message}</Notice>}
    </Card>
  )
}
