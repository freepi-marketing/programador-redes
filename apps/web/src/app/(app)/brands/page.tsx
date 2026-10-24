import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'

export default async function BrandsPage() {
  const supabase = await createClient()
  const { data: brands } = await supabase
    .from('brands')
    .select('id, name, color, timezone, social_accounts(count)')
    .order('name')

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Marcas</h1>
        <Link href="/brands/new" className="rounded-md bg-black px-3 py-2 text-sm text-white">Nueva marca</Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {brands?.map((b) => (
          <li key={b.id}>
            <Link href={`/brands/${b.id}`} className="flex items-center gap-3 rounded-lg border p-4 hover:bg-gray-50">
              <span className="h-4 w-4 rounded-full" style={{ backgroundColor: b.color }} />
              <span className="flex-1 font-medium">{b.name}</span>
              <span className="text-sm text-gray-500">{b.social_accounts[0]?.count ?? 0} cuentas</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
