'use client'

import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { cn } from '@/lib/ui/cn'
import { periodInsight } from './insight-actions'

/** "Lectura del periodo": arranca con un resumen armado con los números y lo cambia por el de Claude cuando llega. */
export function InsightCard({ cacheKey, facts, fallback, tip }: { cacheKey: string; facts: string; fallback: string; tip: string | null }) {
  const [text, setText] = useState(fallback)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setText(fallback)
    setLoading(true)
    periodInsight(cacheKey, facts)
      .then((written) => { if (alive && written) setText(written) })
      .catch(() => undefined)
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [cacheKey, facts, fallback])

  return (
    <section
      className="flex min-w-0 flex-col rounded-[22px] border border-line p-5"
      style={{ background: 'linear-gradient(160deg, color-mix(in srgb, var(--fl-yellow) 11%, transparent), color-mix(in srgb, var(--brand) 9%, transparent) 60%, transparent), var(--surface)' }}
    >
      <h2 className="flex items-center gap-1.5 text-[13.5px] font-medium text-fg-2">
        <Sparkles className={cn('size-3.5 text-active-text', loading && 'motion-safe:animate-pulse')} aria-hidden />
        Lectura del periodo
      </h2>
      <p aria-live="polite" className="mt-3 text-[17px] font-medium leading-snug tracking-[-0.01em] text-fg">{text}</p>
      {tip && <p className="mt-auto border-t border-line pt-3.5 text-body text-fg-2">{tip}</p>}
    </section>
  )
}
