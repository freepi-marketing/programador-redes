import { CalendarClock, Plus, Upload } from 'lucide-react'
import { ButtonLink } from '@/components/ui'

/** Botones rápidos: con una marca van directo; con varias, al selector de marca. */
export function QuickActions({ hrefs }: { hrefs: { post: string; media: string; activity: string } }) {
  return (
    <>
      <ButtonLink href={hrefs.post} size="sm" scroll={false} variant="primary"><Plus aria-hidden />Nueva publicación</ButtonLink>
      <ButtonLink href={hrefs.activity} size="sm"><CalendarClock aria-hidden />Nueva actividad</ButtonLink>
      <ButtonLink href={hrefs.media} size="sm" scroll={false}><Upload aria-hidden />Subir archivos</ButtonLink>
    </>
  )
}
