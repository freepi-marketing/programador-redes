'use client'

import { useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BrandDot } from '@/components/ui'
import { Modal } from '@/components/ui/modal'

export function BrandPickerModal({ closeHref, options }: { closeHref: string; options: { id: string; name: string; color: string; href: string }[] }) {
  const router = useRouter()
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  return (
    <Modal title="¿Para qué marca es?" size="sm" onClose={close}>
      <ul className="space-y-1 p-3">
        {options.map((o) => (
          <li key={o.id}>
            <Link href={o.href} scroll={false} className="flex items-center gap-3 rounded-ctrl px-3 py-2.5 text-body text-fg hover:bg-line/40">
              <BrandDot color={o.color} size="md" />
              {o.name}
            </Link>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
