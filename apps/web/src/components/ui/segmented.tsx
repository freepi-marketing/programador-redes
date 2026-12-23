import Link from 'next/link'
import { cn } from '@/lib/ui/cn'

export function Segmented({ items }: { items: { label: string; href: string; active: boolean; scroll?: boolean }[] }) {
  return (
    <div className="inline-flex rounded-full border border-line bg-surface p-1">
      {items.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          scroll={item.scroll}
          aria-current={item.active ? 'page' : undefined}
          className={cn(
            'whitespace-nowrap rounded-full px-3 py-1 text-control transition',
            item.active ? 'bg-primary-soft text-primary-text' : 'text-fg-2 hover:text-fg',
          )}
        >
          {item.label}
        </Link>
      ))}
    </div>
  )
}
