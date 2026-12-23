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
      className="flex min-w-0 flex-col rounded-[26px] border border-line p-5 shadow-[var(--card-shadow)]"
      style={{ background: 'radial-gradient(110% 90% at 0% 0%, color-mix(in srgb, var(--brand) 14%, transparent), transparent 60%), radial-gradient(80% 70% at 100% 100%, color-mix(in srgb, var(--fl-pink) 9%, transparent), transparent 65%), var(--surface)' }}
    >
      <h2 className="font-display flex items-center gap-1.5 text-[13px] font-semibold text-fg">
        <Sparkles className={cn('size-3.5 text-primary-text', loading && 'motion-safe:animate-pulse')} aria-hidden />
        Lectura del periodo
      </h2>
      <p aria-live="polite" className="mt-3 text-[15.5px] font-normal leading-relaxed text-fg">{text}</p>
      {tip && <p className="mt-auto border-t border-line pt-3.5 text-body text-fg-2">{tip}</p>}
    </section>
  )
}
