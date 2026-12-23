import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/ui/cn'

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-row border border-line bg-surface shadow-[0_1px_2px_rgba(11,31,75,0.03)]', className)} {...props} />
}

/** Fila de lista: miniatura, texto con metadatos y lado derecho. */
export function ListRow({ thumb, title, meta, aside, className }: {
  thumb?: React.ReactNode
  title: React.ReactNode
  meta?: React.ReactNode
  aside?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-center gap-3 rounded-row border border-line bg-surface px-3 py-2', className)}>
      {thumb && <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-ctrl bg-line">{thumb}</div>}
      <div className="min-w-0 flex-1">
        <div className="truncate text-body text-fg">{title}</div>
        {meta && <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-meta text-muted">{meta}</div>}
      </div>
      {aside && <div className="flex shrink-0 items-center gap-2">{aside}</div>}
    </div>
  )
}
