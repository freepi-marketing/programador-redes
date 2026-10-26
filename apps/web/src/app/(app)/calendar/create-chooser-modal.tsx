'use client'

import { useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CalendarClock, Flag, Megaphone, Send } from 'lucide-react'
import { Modal } from '@/components/ui/modal'

export function CreateChooserModal({ closeHref, hrefs }: { closeHref: string; hrefs: { post: string; activity: string; campaign: string; ad: string } }) {
  const router = useRouter()
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  const options = [
    { href: hrefs.post, icon: Send, label: 'Publicación', hint: 'Post, carrusel, story o reel' },
    { href: hrefs.activity, icon: CalendarClock, label: 'Actividad', hint: 'Junta, grabación o tarea' },
    { href: hrefs.campaign, icon: Flag, label: 'Campaña', hint: 'Periodo con objetivo y presupuesto' },
    { href: hrefs.ad, icon: Megaphone, label: 'Anuncio', hint: 'Publicidad planeada en Meta' },
  ]
  return (
    <Modal title="¿Qué quieres crear?" size="sm" onClose={close}>
      <ul className="space-y-1 p-3">
        {options.map((o) => (
          <li key={o.label}>
            <Link href={o.href} scroll={false} className="flex items-center gap-3 rounded-ctrl px-3 py-2.5 hover:bg-line/40">
              <span className="grid size-9 place-items-center rounded-ctrl bg-primary-soft text-primary-text"><o.icon className="size-4" aria-hidden /></span>
              <span>
                <span className="block text-group text-fg">{o.label}</span>
                <span className="block text-meta text-muted">{o.hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
