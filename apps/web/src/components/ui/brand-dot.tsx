import { cn } from '@/lib/ui/cn'

const SIZE = { sm: 'size-2', md: 'size-3' } as const

export function BrandDot({ color, size = 'sm', className }: { color: string; size?: keyof typeof SIZE; className?: string }) {
  return <span aria-hidden className={cn('inline-block shrink-0 rounded-full', SIZE[size], className)} style={{ backgroundColor: color }} />
}
