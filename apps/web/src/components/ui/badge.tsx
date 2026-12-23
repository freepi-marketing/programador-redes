import { STATUS_LABEL, STATUS_TONE, type TargetStatus } from '@/lib/posts/status'
import { cn } from '@/lib/ui/cn'
import { TONE_CLASS, type Tone } from '@/lib/ui/tone'

const SIZE = {
  md: 'px-2 py-[3px]',
  xs: 'px-1.5 py-px',
} as const

export function Badge({ tone = 'neutral', size = 'md', title, className, children }: { tone?: Tone; size?: keyof typeof SIZE; title?: string; className?: string; children: React.ReactNode }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-badge text-badge', SIZE[size], TONE_CLASS[tone], className)}>
      {children}
    </span>
  )
}

/** Etiqueta neutra para tipo de contenido (Post, Reel, Historia…). */
export function Tag({ children, className }: { children: React.ReactNode; className?: string }) {
  return <Badge tone="neutral" className={className}>{children}</Badge>
}

export function StatusBadge({ status, title }: { status: TargetStatus; title?: string }) {
  return <Badge tone={STATUS_TONE[status]} title={title}>{STATUS_LABEL[status]}</Badge>
}
