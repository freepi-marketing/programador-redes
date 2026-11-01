'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { Badge, BrandDot, Button, buttonClass, Notice, Select } from '@/components/ui'
import { Modal } from '@/components/ui/modal'
import type { MonthRow } from '@/lib/notion/import'
import { monthLabel, shiftMonth } from '@/lib/notion/month'
import { cn } from '@/lib/ui/cn'
import { importNotionPieces, listNotionMonth, type NotionImportResult, type NotionMonthResult } from './notion-actions'

export interface NotionBrand { id: string; name: string; color: string; linked: boolean }

const DAY = new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })

export function NotionImportButton({ brands, brandId, month: visibleMonth }: { brands: NotionBrand[]; brandId: string | null; month: string }) {
  const router = useRouter()
  const linkedBrands = brands.filter((b) => b.linked)
  const initialBrand = brandId ?? (linkedBrands.length === 1 ? linkedBrands[0].id : '')

  const [open, setOpen] = useState(false)
  const [selectedBrand, setSelectedBrand] = useState(initialBrand)
  const [month, setMonth] = useState(visibleMonth)
  const [list, setList] = useState<NotionMonthResult | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [result, setResult] = useState<NotionImportResult | null>(null)
  const [loading, startLoad] = useTransition()
  const [importing, startImport] = useTransition()
  const lastLoad = useRef(0)

  // Cada carga invalida a la anterior: cambiar rápido de mes no deja una lista vieja.
  function load(nextBrand: string, nextMonth: string) {
    const id = ++lastLoad.current
    setSelected(new Set())
    setList(null)
    if (!nextBrand) return
    startLoad(async () => {
      const next = await listNotionMonth(nextBrand, nextMonth).catch(() => ({ ok: false as const, error: 'No se pudo leer el calendario. Inténtalo de nuevo.' }))
      if (id === lastLoad.current) setList(next)
    })
  }

  function openModal() {
    setOpen(true)
    setResult(null)
    setSelectedBrand(initialBrand)
    setMonth(visibleMonth)
    load(initialBrand, visibleMonth)
  }

  function changeMonth(delta: number) {
    const next = shiftMonth(month, delta)
    setMonth(next)
    setResult(null)
    load(selectedBrand, next)
  }

  function changeBrand(next: string) {
    setSelectedBrand(next)
    setResult(null)
    load(next, month)
  }

  const rows = list?.ok ? list.rows : []
  const importable = rows.filter((r) => r.importable)
  const allSelected = importable.length > 0 && selected.size === importable.length

  function toggle(pageId: string) {
    const next = new Set(selected)
    if (!next.delete(pageId)) next.add(pageId)
    setSelected(next)
  }

  function run() {
    startImport(async () => {
      setResult(null)
      const next = await importNotionPieces(selectedBrand, month, [...selected]).catch(() => ({ ok: false as const, error: 'No se pudo traer el calendario. Inténtalo de nuevo.' }))
      setResult(next)
      router.refresh()
      load(selectedBrand, month)
    })
  }

  const fixedBrand = brandId ? brands.find((b) => b.id === brandId) : null
  const busy = loading || importing

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" onClick={openModal} title="Elige piezas para copiarlas como borradores. No cambia nada en Notion.">
        <Download aria-hidden />Traer de Notion
      </Button>
      {!open && result && <Notice tone={result.ok ? 'success' : 'danger'} className="py-1">{result.ok ? result.message : result.error}</Notice>}

      {open && (
        <Modal title="Traer de Notion" size="md" onClose={() => setOpen(false)}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            {fixedBrand ? (
              <span className="inline-flex min-w-0 items-center gap-1.5 text-group text-fg"><BrandDot color={fixedBrand.color} />{fixedBrand.name}</span>
            ) : (
              <Select inline aria-label="Marca" value={selectedBrand} onChange={(e) => changeBrand(e.target.value)} className="max-w-full">
                {linkedBrands.length > 1 && <option value="">Elige una marca</option>}
                {linkedBrands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            )}
            <div className="flex items-center gap-1">
              <Button size="sm" aria-label="Mes anterior" onClick={() => changeMonth(-1)} disabled={importing}><ChevronLeft aria-hidden /></Button>
              <span className="w-36 text-center text-body text-fg" aria-live="polite">{monthLabel(month)}</span>
              <Button size="sm" aria-label="Mes siguiente" onClick={() => changeMonth(1)} disabled={importing}><ChevronRight aria-hidden /></Button>
            </div>
          </div>

          <div className="min-h-40 flex-1 overflow-y-auto">
            {result && <Notice tone={result.ok ? 'success' : 'danger'} className="m-3">{result.ok ? result.message : result.error}</Notice>}
            {!selectedBrand && <p className="p-4 text-body text-muted">Elige la marca para ver su calendario.</p>}
            {selectedBrand && !list && <p className="p-4 text-body text-muted">Leyendo el calendario…</p>}
            {list && !list.ok && (
              <div className="space-y-3 p-4">
                <Notice>{list.error}</Notice>
                {list.unlinked && <Link href={`/brands/${selectedBrand}#notion`} className={buttonClass('secondary')}>Ligar un calendario a esta marca</Link>}
              </div>
            )}
            {list?.ok && !rows.length && <p className="p-4 text-body text-muted">No hay piezas con fecha en {monthLabel(month).toLowerCase()}.</p>}
            {rows.length > 0 && (
              <ul className="divide-y divide-line">
                {rows.map((row) => (
                  <li key={row.pageId}>
                    <label className={cn('flex items-start gap-3 px-4 py-2.5', row.importable ? 'cursor-pointer hover:bg-line/30' : 'opacity-60')}>
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 accent-pink"
                        checked={selected.has(row.pageId)}
                        disabled={!row.importable || importing}
                        onChange={() => toggle(row.pageId)}
                      />
                      <span className="w-14 shrink-0 text-meta text-fg-2 first-letter:uppercase">{DAY.format(new Date(`${row.day}T12:00:00Z`))}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-body text-fg">{row.title ?? 'Pieza sin nombre'}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-muted">
                          {row.formato && <span>{row.formato}</span>}
                          {row.estado && <span>{row.estado}</span>}
                          {row.label && <Badge size="xs" tone={row.importable ? 'info' : 'neutral'}>{row.label}</Badge>}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3">
            <Button onClick={() => setSelected(allSelected ? new Set() : new Set(importable.map((r) => r.pageId)))} disabled={busy || !importable.length}>
              {allSelected ? 'Quitar todas' : 'Todo el mes'}
            </Button>
            <Button variant="primary" onClick={run} disabled={busy || !selected.size} title="Crea borradores. No cambia nada en Notion.">
              <Download aria-hidden />{importing ? 'Trayendo…' : `Traer ${selected.size}`}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
