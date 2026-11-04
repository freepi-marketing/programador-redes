import { notFound } from 'next/navigation'
import { Notice, PageHeader } from '@/components/ui'
import { loadPauta } from '@/lib/pautas/queries'
import { formData } from '../form-data'
import { PautaForm } from '../pauta-form'

const text = (n: number | null) => (n === null ? '' : String(n))

export default async function EditPautaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [pauta, data] = await Promise.all([loadPauta(id), formData(id)])
  if (!pauta) notFound()
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader back={{ href: '/pautas', label: 'Pautas' }} title={pauta.name} subtitle={pauta.client} />
      {!pauta.brandId ? (
        <Notice tone="active">Pauta importada de un cliente que no es marca de Planner: es historial y no se edita.</Notice>
      ) : (
        <PautaForm
          {...data}
          initial={{
            id: pauta.id, brandId: pauta.brandId, name: pauta.name, platform: pauta.platform, internal: pauta.internal, price: text(pauta.price),
            commissionPct: text(pauta.commissionPct), budget: text(pauta.budget), startsOn: pauta.startsOn ?? '', endsOn: pauta.endsOn ?? '',
            manualCost: text(pauta.manualCost), cancelled: pauta.cancelled, paid: pauta.paid, paidOn: pauta.paidOn ?? '', campaigns: pauta.links,
          }}
        />
      )}
    </div>
  )
}
