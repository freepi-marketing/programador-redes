'use client'

import { useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink } from 'lucide-react'
import { BrandDot, StatusBadge } from '@/components/ui'
import { Modal } from '@/components/ui/modal'
import type { AccountLite, BrandLite, LibraryItem } from '@/lib/posts/queries'
import type { TargetStatus } from '@/lib/posts/status'
import { PostEditor, type EditorInitial } from '../posts/post-editor'

export function PostModal({ closeHref, brand, accounts, library, campaigns, initial, statuses, canPublishDirectly = true }: {
  closeHref: string
  brand: BrandLite
  accounts: AccountLite[]
  library: LibraryItem[]
  campaigns: { id: string; name: string }[]
  initial: EditorInitial
  statuses: TargetStatus[]
  canPublishDirectly?: boolean
}) {
  const router = useRouter()
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  const title = initial.postId ? 'Editar publicación' : 'Nueva publicación'

  return (
    <Modal
      title={title}
      onClose={close}
      header={
        <>
          <BrandDot color={brand.color} size="md" />
          <h2 className="text-section text-fg">{title}</h2>
          <span className="text-meta text-muted">{brand.name}</span>
          {statuses.map((s, i) => <StatusBadge key={i} status={s} />)}
          {initial.postId && (
            <Link href={`/posts/${initial.postId}`} className="inline-flex items-center gap-1 text-control text-info-text hover:underline">
              Ver detalle<ExternalLink className="size-3.5" aria-hidden />
            </Link>
          )}
        </>
      }
    >
      <PostEditor
        key={initial.postId ?? 'nueva'}
        brand={brand}
        accounts={accounts}
        library={library}
        campaigns={campaigns}
        initial={initial}
        canPublishDirectly={canPublishDirectly}
        onCancel={close}
        onSaved={() => {
          router.push(closeHref, { scroll: false })
          router.refresh()
        }}
        onCreatedDraft={(postId) => router.replace(`${closeHref}&editar=${postId}`, { scroll: false })}
      />
    </Modal>
  )
}
