import { cn } from '@/lib/ui/cn'

export function DateChip({ weekday, day, today }: { weekday: string; day: number; today?: boolean }) {
  return (
    <div className={cn('flex h-[62px] flex-col items-center justify-center rounded-[16px] border bg-surface', today ? 'border-pink' : 'border-line')}>
      <span className="eyebrow">{weekday}</span>
      <span className={cn('text-stat', today ? 'text-pink' : 'text-fg')}>{day}</span>
    </div>
  )
}
