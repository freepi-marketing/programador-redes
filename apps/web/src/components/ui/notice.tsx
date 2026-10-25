import { cn } from '@/lib/ui/cn'
import { TONE_CLASS, type Tone } from '@/lib/ui/tone'

/** Aviso en línea (errores, confirmaciones). */
export function Notice({ tone = 'danger', className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <p role={tone === 'danger' ? 'alert' : 'status'} className={cn('rounded-ctrl px-3 py-2 text-body', TONE_CLASS[tone], className)}>
      {children}
    </p>
  )
}
