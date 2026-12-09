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
      aria-label="Elegir mes calendario"
      value={selected ?? ''}
      onChange={(e) => {
        const target = hrefs[e.target.value]
        if (target) router.push(target)
      }}
      className="h-8 w-auto min-w-[140px] py-0 text-meta"
    >
      <option value="" disabled>Otro mes…</option>
      {months.map((m) => (
        <option key={m.ym} value={m.ym}>{m.label}</option>
      ))}
    </Select>
  )
}
