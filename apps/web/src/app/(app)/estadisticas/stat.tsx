import { Card } from '@/components/ui'

export function Stat({ label, value, hint, className }: { label: string; value: string; hint?: string; className?: string }) {
  return (
    <Card className={`space-y-1.5 px-4 py-3 ${className ?? ''}`}>
      <p className="eyebrow">{label}</p>
      <p className="font-mono text-stat tabular-nums text-fg">{value}</p>
      {hint && <p className="text-meta text-muted">{hint}</p>}
    </Card>
  )
}
