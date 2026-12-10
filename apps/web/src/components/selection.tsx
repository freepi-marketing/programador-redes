'use client'

import { createContext, useContext, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, ListChecks, Trash2, X } from 'lucide-react'
import { Button, Notice, useConfirm } from '@/components/ui'
import { cn } from '@/lib/ui/cn'
import { trashMany } from '@/app/(app)/posts/actions'

interface Selection {
  active: boolean
  selected: Set<string>
  toggle(postId: string): void
  setActive(on: boolean): void
}

const Ctx = createContext<Selection | null>(null)

/** Modo "Seleccionar" de Pendientes y Calendario: se eligen publicaciones para mandarlas juntas a la papelera. */
export function SelectionProvider({ children }: { children: React.ReactNode }) {
  const [active, setActiveState] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const value: Selection = {
    active,
    selected,
    toggle: (id) => setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    }),
    setActive: (on) => { setActiveState(on); if (!on) setSelected(new Set()) },
  }
  return <Ctx.Provider value={value}>{children}<SelectionBar /></Ctx.Provider>
}

export function SelectToggle() {
  const s = useContext(Ctx)
  if (!s) return null
  return (
    <Button size="sm" variant={s.active ? 'primary' : 'secondary'} aria-pressed={s.active} onClick={() => s.setActive(!s.active)}>
      <ListChecks aria-hidden />{s.active ? 'Seleccionando' : 'Seleccionar'}
    </Button>
  )
}

/**
 * Envuelve una tarjeta. En modo selección, tocarla la elige en vez de abrirla.
 * `disabled`: tiene algo publicado; eso se elimina por red desde la publicación.
 */
export function Selectable({ postId, disabled, children }: { postId: string; disabled?: boolean; children: React.ReactNode }) {
  const s = useContext(Ctx)
  if (!s?.active) return <>{children}</>
  if (disabled) return <div className="pointer-events-none opacity-40" title="Ya salió: elimínala por red desde la publicación">{children}</div>
  const on = s.selected.has(postId)
  return (
    <div className="relative">
      {children}
      <button
        type="button"
        aria-pressed={on}
        aria-label={on ? 'Quitar de la selección' : 'Elegir'}
        onClick={() => s.toggle(postId)}
        className={cn('absolute inset-0 rounded-[10px] ring-2 transition-shadow', on ? 'bg-pink/10 ring-pink' : 'ring-transparent hover:ring-line-strong')}
      >
        <span className={cn('absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full border', on ? 'border-pink bg-pink text-white' : 'border-line-strong bg-surface')}>
          {on && <Check className="size-3.5" aria-hidden />}
        </span>
      </button>
    </div>
  )
}

function SelectionBar() {
  const s = useContext(Ctx)!
  const router = useRouter()
  const { confirm } = useConfirm()
  const [pending, start] = useTransition()
  const [failed, setFailed] = useState<{ postId: string; error: string }[]>([])
  const ids = [...s.selected]
  if (!s.active && !failed.length) return null
  const run = async () => {
    const ok = await confirm({
      title: `¿Mandar ${ids.length === 1 ? '1 publicación' : `${ids.length} publicaciones`} a la papelera?`,
      message: 'Lo programado deja de estar programado. Se pueden restaurar durante 30 días.',
      details: [{ label: 'Seleccionadas', value: `${ids.length} ${ids.length === 1 ? 'publicación' : 'publicaciones'}` }],
      confirmLabel: 'Mandar a la papelera',
      tone: 'danger',
    })
    if (!ok) return
    start(async () => {
      const r = await trashMany(ids)
      setFailed(r.failed)
      s.setActive(false)
      router.refresh()
    })
  }
  return (
    <div className="fixed inset-x-4 bottom-20 z-30 mx-auto max-w-xl space-y-2 rounded-[14px] border border-line bg-surface p-3 shadow-lg md:bottom-6">
      {s.active && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body text-fg">{ids.length === 0 ? 'Toca las publicaciones que quieras' : `${ids.length} elegidas`}</span>
          <span className="ml-auto flex gap-2">
            <Button variant="danger" size="sm" disabled={pending || ids.length === 0} onClick={run}><Trash2 aria-hidden />Mandar a la papelera</Button>
            <Button size="sm" variant="ghost" onClick={() => s.setActive(false)}><X aria-hidden />Cancelar</Button>
          </span>
        </div>
      )}
      {failed.length > 0 && (
        <Notice>
          <span className="flex items-start gap-2">
            <span className="flex-1">
              {failed.length === 1 ? '1 no se movió' : `${failed.length} no se movieron`}:
              <ul className="mt-1 list-disc pl-5">
                {failed.map((f) => <li key={f.postId}><Link className="underline" href={`/posts/${f.postId}`}>Abrir</Link>: {f.error}</li>)}
              </ul>
            </span>
            <button type="button" aria-label="Cerrar" onClick={() => setFailed([])}><X className="size-4" aria-hidden /></button>
          </span>
        </Notice>
      )}
    </div>
  )
}
