import Link from 'next/link'
import type { ButtonHTMLAttributes, ComponentProps } from 'react'
import { cn } from '@/lib/ui/cn'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'md' | 'sm' | 'lg'

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-pink-strong text-white shadow-[0_6px_16px_-6px_rgba(240,77,161,0.55)] hover:brightness-95',
  secondary: 'border border-line-strong bg-surface text-fg-2 hover:bg-surface-2 hover:text-fg',
  ghost: 'text-fg-2 hover:bg-line/50 hover:text-fg',
  danger: 'border border-danger-text/40 text-danger-text hover:bg-danger-soft',
}

const SIZE: Record<ButtonSize, string> = {
  md: 'h-8 px-3.5',
  sm: 'h-7 px-3',
  lg: 'h-9 px-4.5',
}

/** Clases de botón para usar también en <a> y <label>. */
export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', extra?: string) {
  return cn(
    'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-control transition',
    'disabled:pointer-events-none disabled:opacity-40 motion-safe:active:scale-[0.98] [&_svg]:size-3.5',
    VARIANT[variant],
    SIZE[size],
    extra,
  )
}

type Look = { variant?: ButtonVariant; size?: ButtonSize }

export function Button({ variant, size, className, type = 'button', ...props }: Look & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />
}

export function ButtonLink({ variant, size, className, ...props }: Look & ComponentProps<typeof Link>) {
  return <Link className={buttonClass(variant, size, className)} {...props} />
}
