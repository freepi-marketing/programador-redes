import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatBytes, formatDuration } from '@/lib/media/format'
import { createClient } from '@/lib/supabase/server'
import { MediaUploader } from './media-uploader'

export default async function MediaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('id, name').eq('id', id).maybeSingle()
  if (!brand) notFound()

  const { data: assets } = await supabase
    .from('media_assets')
    .select('id, kind, width, height, duration_sec, size_bytes, thumbnail_path, probed_at, probe_error, storage_path')
    .eq('brand_id', id)
    .not('uploaded_at', 'is', null)
    .order('created_at', { ascending: false })
    .limit(200)

  const thumbPaths = (assets ?? []).flatMap((a) => (a.thumbnail_path ? [a.thumbnail_path] : []))
  const { data: signed } = thumbPaths.length
    ? await supabase.storage.from('media').createSignedUrls(thumbPaths, 3600)
    : { data: [] }
  const thumbUrl = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]))

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link href={`/brands/${id}`} className="text-sm text-gray-500">← {brand.name}</Link>
        <h1 className="text-xl font-semibold">Biblioteca de medios</h1>
      </div>
      <MediaUploader brandId={id} />
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {assets?.map((a) => (
          <li key={a.id} className="overflow-hidden rounded-lg border">
            <div className="flex aspect-square items-center justify-center bg-gray-100">
              {a.thumbnail_path && thumbUrl.get(a.thumbnail_path) ? (
                <img src={thumbUrl.get(a.thumbnail_path)!} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="text-xs text-gray-500">{a.probe_error ? 'No se pudo leer' : 'Procesando…'}</span>
              )}
            </div>
            <div className="space-y-0.5 p-2 text-xs text-gray-600">
              <p className="truncate">{a.storage_path.split('/').pop()}</p>
              <p>
                {a.kind === 'video' ? 'Video' : 'Imagen'}
                {a.width && a.height ? ` · ${a.width}×${a.height}` : ''}
                {a.duration_sec ? ` · ${formatDuration(Number(a.duration_sec))}` : ''}
                {` · ${formatBytes(a.size_bytes)}`}
              </p>
              {a.probe_error && <p className="text-red-600">{a.probe_error}</p>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
