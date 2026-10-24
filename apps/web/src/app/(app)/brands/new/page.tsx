import { BrandForm } from '../brand-form'
import { createBrand } from '../actions'

export default function NewBrandPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Nueva marca</h1>
      <BrandForm action={createBrand} submitLabel="Crear marca" />
    </div>
  )
}
