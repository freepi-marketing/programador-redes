'use client'

import { useRouter } from 'next/navigation'
import { Select } from '@/components/ui'

export function MonthPicker({
  months,
  selected,
  hrefs,
}: {
  months: { ym: string; label: string }[]
  selected: string | null
  hrefs: Record<string, string>
}) {
  const router = useRouter()
  return (
    <Select
      inline
      aria-label="Elegir mes calendario"
      value={selected ?? ''}
      onChange={(e) => {
        const target = hrefs[e.target.value]
        if (target) router.push(target)
      }}
      className="min-w-[136px] rounded-full bg-surface py-0 text-meta"
    >
      <option value="" disabled>Otro mes…</option>
      {months.map((m) => (
        <option key={m.ym} value={m.ym}>{m.label}</option>
      ))}
    </Select>
  )
}
