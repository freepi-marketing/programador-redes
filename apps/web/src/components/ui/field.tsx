import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/ui/cn'

const CONTROL = 'rounded-ctrl border border-line bg-bg px-3 text-body text-fg placeholder:text-muted hover:border-line-strong focus:border-line-strong disabled:opacity-50'

/** `inline` = compacto y del ancho de su contenido; si no, alto normal y todo el ancho. */
const SIZE = (inline?: boolean) => (inline ? 'h-8 w-auto' : 'h-9 w-full')

export function Input({ inline, className, ...props }: { inline?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(CONTROL, SIZE(inline), className)} {...props} />
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(CONTROL, 'w-full py-2', className)} {...props} />
}

export function Select({ inline, className, ...props }: { inline?: boolean } & SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(CONTROL, SIZE(inline), 'pr-8', className)} {...props} />
}

/** Etiqueta en eyebrow + control + ayuda o error. */
export function Field({ label, hint, error, className, children }: { label: string; hint?: React.ReactNode; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn('block space-y-1.5', className)}>
      <span className="eyebrow block">{label}</span>
      {children}
      {hint && <span className="block text-meta text-muted">{hint}</span>}
      {error && <span className="block text-meta text-danger-text">{error}</span>}
    </label>
  )
}
