import type { Db } from '@programador/db'
import type { Network } from '@programador/publishers/rules'
import type { EditorMediaMeta } from './validate'

/** Lecturas con un cliente dado (el de la sesión del panel o el del token del MCP); RLS decide qué se ve. */

export const MEDIA_META_COLUMNS =
  'id, kind, width, height, duration_sec, publish_mime, publish_size_bytes, video_codec, probed_at, probe_error, purged_at'

export interface MediaMetaRow {
  id: string
  kind: 'image' | 'video'
  width: number | null
  height: number | null
  duration_sec: number | string | null
  publish_mime: string | null
  publish_size_bytes: number | null
  video_codec: string | null
  probed_at: string | null
  probe_error: string | null
  purged_at: string | null
}

export type MediaMeta = EditorMediaMeta & { failed: boolean }

export function toMediaMeta(r: MediaMetaRow): MediaMeta {
  return {
    id: r.id,
    ready: Boolean(r.probed_at && r.publish_mime && !r.probe_error && !r.purged_at),
    purged: Boolean(r.purged_at),
    failed: Boolean(r.probe_error),
    kind: r.kind,
    mime: r.publish_mime ?? '',
    width: r.width ?? 0,
    height: r.height ?? 0,
    durationSec: r.duration_sec === null ? null : Number(r.duration_sec),
    sizeBytes: r.publish_size_bytes ?? 0,
    videoCodec: r.video_codec,
  }
}

export interface BrandRow { id: string; name: string; color: string; timezone: string; auto_approve_claude: boolean }

export async function brandWith(db: Db, brandId: string): Promise<BrandRow | null> {
  const { data, error } = await db.from('brands').select('id, name, color, timezone, auto_approve_claude').eq('id', brandId).maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

/** id de cuenta → red, solo de la marca. */
export async function accountNetworks(db: Db, brandId: string): Promise<Map<string, Network>> {
  const { data, error } = await db.from('social_accounts').select('id, network').eq('brand_id', brandId)
  if (error) throw new Error(error.message)
  return new Map((data ?? []).map((a) => [a.id, a.network as Network]))
}

/** Metadatos de los archivos pedidos, solo de la marca y ya subidos, en el orden pedido; los que no existen se omiten. */
export async function mediaMetaWith(db: Db, brandId: string, ids: string[]): Promise<MediaMeta[]> {
  if (!ids.length) return []
  const { data, error } = await db.from('media_assets').select(MEDIA_META_COLUMNS).eq('brand_id', brandId).in('id', ids).not('uploaded_at', 'is', null)
  if (error) throw new Error(error.message)
  const byId = new Map(((data ?? []) as MediaMetaRow[]).map((r) => [r.id, toMediaMeta(r)]))
  return ids.map((id) => byId.get(id)).filter((m): m is MediaMeta => m !== undefined)
}
