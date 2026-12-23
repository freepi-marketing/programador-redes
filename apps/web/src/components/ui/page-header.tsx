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
        className="pointer-events-none absolute inset-x-0 -top-16 -z-10 h-64 md:-inset-x-4"
        style={{
          background: `radial-gradient(56% 90% at 32% 0%, color-mix(in srgb, ${color} 14%, transparent), transparent 72%), radial-gradient(40% 78% at 82% 8%, color-mix(in srgb, var(--fl-blue) 8%, transparent), transparent 72%)`,
          maskImage: 'linear-gradient(to right, transparent 0%, black 16%, black 86%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 16%, black 86%, transparent 100%)',
        }}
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
