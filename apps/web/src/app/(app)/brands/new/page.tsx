import { Card, PageHeader } from '@/components/ui'
import { BrandForm } from '../brand-form'
import { createBrand } from '../actions'

export default function NewBrandPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Nueva marca" back={{ href: '/brands', label: 'Marcas' }} />
      <Card className="max-w-md p-4">
        <BrandForm action={createBrand} submitLabel="Crear marca" />
      </Card>
    </div>
  )
}
