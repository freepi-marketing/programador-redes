import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'

export function PageHeader({ title, subtitle, back, actions }: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  back?: { href: string; label: string }
  actions?: React.ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
      <div className="min-w-0 space-y-0.5">
        {back && (
          <Link href={back.href} className="inline-flex items-center gap-0.5 text-meta text-muted hover:text-fg">
            <ChevronLeft className="size-3.5" aria-hidden />
            {back.label}
          </Link>
        )}
        <h1 className="flex items-center gap-2 text-title text-fg">{title}</h1>
        {subtitle && <p className="text-subtitle text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
