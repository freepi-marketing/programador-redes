import { EmptyState, PageHeader } from '@/components/ui'
import { createClient } from '@/lib/supabase/server'
import { loadBrands } from '@/lib/posts/queries'
import { readTrash } from '@/lib/posts/trash'
import { TrashList } from './trash-list'

import { requireRole } from '@/lib/auth/server-role'
export default async function TrashPage() {
  await requireRole(['admin', 'community'])
  const [items, brands] = await Promise.all([readTrash(await createClient(), { limit: 200 }), loadBrands()])
  const brandById = new Map(brands.map((b) => [b.id, b]))
  return (
    <div className="space-y-4">
      <PageHeader
        title="Papelera"
        subtitle="Se borra sola a los 30 días. Los números de lo que se publicó se quedan en Estadísticas."
      />
      {items.length === 0
        ? <EmptyState title="La papelera está vacía." />
        : <TrashList items={items.map((i) => ({ ...i, brand: brandById.get(i.brandId) ?? null }))} />}
    </div>
  )
}
