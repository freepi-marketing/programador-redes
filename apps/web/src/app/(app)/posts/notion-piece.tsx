import { ExternalLink } from 'lucide-react'
import type { NotionContext } from '@/lib/notion/mapping'

/** De qué pieza de Notion viene la publicación; el brief visual vive allá. */
export function NotionPiece({ notion }: { notion: NotionContext }) {
  return (
    <section className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-row border border-line bg-bg p-3" aria-label="Pieza de Notion">
      <span className="eyebrow">Pieza</span>
      <span className="min-w-0 flex-1 text-body text-fg">{notion.title ?? 'Sin nombre'}</span>
      <a href={notion.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-control text-info-text hover:underline">
        Ver en Notion<ExternalLink className="size-3.5" aria-hidden />
      </a>
    </section>
  )
}
