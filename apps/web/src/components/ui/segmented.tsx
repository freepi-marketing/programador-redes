import Link from 'next/link'
import { cn } from '@/lib/ui/cn'

export function Segmented({ items }: { items: { label: string; href: string; active: boolean }[] }) {
  return (
    <div className="inline-flex rounded-ctrl border border-line bg-surface p-0.5">
      {items.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          aria-current={item.active ? 'page' : undefined}
          className={cn('rounded-[6px] px-2.5 py-1 text-control', item.active ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg')}
        >
          {item.label}
        </Link>
      ))}
    </div>
  )
}
