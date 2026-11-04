import { PageHeader } from '@/components/ui'
import { formData } from '../form-data'
import { PautaForm } from '../pauta-form'

export default async function NewPautaPage() {
  const data = await formData(null)
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader back={{ href: '/pautas', label: 'Pautas' }} title="Nueva pauta" />
      <PautaForm
        {...data}
        initial={{ id: null, brandId: '', name: '', platform: 'meta', internal: false, price: '', commissionPct: '', budget: '', startsOn: '', endsOn: '', manualCost: '', cancelled: false, paid: false, paidOn: '', campaigns: [] }}
      />
    </div>
  )
}
