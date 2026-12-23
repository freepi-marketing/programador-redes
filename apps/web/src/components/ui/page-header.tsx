import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'

/**
 * Encabezado de página: el subtítulo va arriba en pequeño, el título en grande con un punto de color
 * y un resplandor suave detrás (`accent`: el color de la marca; por defecto, rosa).
 */
export function PageHeader({ title, subtitle, back, actions, accent }: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  back?: { href: string; label: string }
  actions?: React.ReactNode
  accent?: string
}) {
  const color = accent ?? 'var(--fl-pink)'
  return (
    <header className="relative flex flex-wrap items-end justify-between gap-3">
      {/* Detrás de todo el contenido: el fondo vive en html, así el z negativo queda encima de él. */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-x-4 -top-16 -z-10 h-64"
        style={{ background: `radial-gradient(60% 100% at 18% 0%, color-mix(in srgb, ${color} 18%, transparent), transparent 70%), radial-gradient(40% 80% at 88% 8%, color-mix(in srgb, var(--fl-blue) 9%, transparent), transparent 70%)` }}
      />
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-1 inline-flex items-center gap-0.5 text-meta text-muted hover:text-fg">
            <ChevronLeft className="size-3.5" aria-hidden />
            {back.label}
          </Link>
        )}
        {subtitle && <p className="eyebrow">{subtitle}</p>}
        <h1 className="font-display mt-1 flex min-w-0 items-center gap-2 text-[24px] font-semibold leading-tight tracking-[-0.03em] text-fg sm:text-[30px]">
          <span className="flex min-w-0 items-center gap-2 truncate">{title}</span>
          <span aria-hidden className="-ml-2" style={{ color }}>.</span>
        </h1>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
