import { notFound } from 'next/navigation'
import { Film, ImageIcon } from 'lucide-react'
import { Badge, EmptyState, PageHeader } from '@/components/ui'
import { formatBytes, formatDuration } from '@/lib/media/format'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'
import { DeleteMediaButton } from './delete-media-button'
import { MediaUploader } from './media-uploader'

export default async function MediaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('id, name').eq('id', id).maybeSingle()
  if (!brand) notFound()

  const { data: assets } = await supabase
    .from('media_assets')
    .select('id, kind, width, height, duration_sec, size_bytes, thumbnail_path, probed_at, probe_error, storage_path, purged_at')
    .eq('brand_id', id)
    .not('uploaded_at', 'is', null)
    .order('created_at', { ascending: false })
    .limit(200)

  const storage = mediaStorage()
  const thumbUrl = new Map(
    await Promise.all(
      (assets ?? []).flatMap((a) =>
        a.thumbnail_path ? [storage.presignGet(a.thumbnail_path).then((url) => [a.thumbnail_path!, url] as const)] : [],
      ),
    ),
  )

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: `/brands/${id}`, label: brand.name }} title="Biblioteca de medios" subtitle={`${assets?.length ?? 0} archivos`} />
      <MediaUploader brandId={id} />
      {!assets?.length ? (
        <EmptyState title="Sube tus primeros archivos" body="Fotos y videos quedan listos para usarse en cualquier publicación de la marca." />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-5">
          {assets.map((a) => (
            <li key={a.id} className="overflow-hidden rounded-chip border border-line bg-surface">
              <div className="group relative flex aspect-square items-center justify-center bg-line">
                {a.thumbnail_path && thumbUrl.get(a.thumbnail_path) ? (
                  <img src={thumbUrl.get(a.thumbnail_path)!} alt="" className="size-full object-cover" />
                ) : (
                  <Badge tone={a.probe_error ? 'danger' : 'neutral'}>{a.probe_error ? 'No se pudo leer' : 'Procesando…'}</Badge>
                )}
                {a.purged_at && <span className="absolute inset-x-0 bottom-0 bg-scrim px-1 py-0.5 text-center text-badge text-white">Archivado · ya publicado</span>}
                <span className="absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-badge bg-scrim text-white">
                  {a.kind === 'video' ? <Film className="size-3.5" aria-label="Video" /> : <ImageIcon className="size-3.5" aria-label="Imagen" />}
                </span>
                <DeleteMediaButton assetId={a.id} name={a.storage_path.split('/').pop() ?? 'archivo'} />
              </div>
              <div className="space-y-0.5 p-2">
                <p className="truncate text-body text-fg">{a.storage_path.split('/').pop()}</p>
                <p className="text-meta text-muted">
                  {a.kind === 'video' ? 'Video' : 'Imagen'}
                  {a.width && a.height ? ` · ${a.width}×${a.height}` : ''}
                  {a.duration_sec ? ` · ${formatDuration(Number(a.duration_sec))}` : ''}
                  {` · ${formatBytes(a.size_bytes)}`}
                </p>
                {a.probe_error && <p className="text-meta text-danger-text">{a.probe_error}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
