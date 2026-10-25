import { Send } from 'lucide-react'

export function Wordmark({ compact }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span className="grid size-7 shrink-0 place-items-center rounded-ctrl bg-pink text-white">
        <Send className="size-4" aria-hidden />
      </span>
      {!compact && <span className="text-section font-bold text-fg">Programador</span>}
    </span>
  )
}
