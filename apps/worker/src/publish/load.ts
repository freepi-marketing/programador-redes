import { readSecret, type Db } from '@programador/db'
import type { Format, MediaInput, Network } from '@programador/publishers'
import { readCover } from '@programador/publishers/rules'
import type { Storage } from '@programador/storage'
import { LoadError, type Claimed, type Loaded } from './engine'

export type ClaimedRow = Claimed & { post_id: string; format: Format; caption_override: string | null; options: unknown }

const URL_TTL_SEC = 24 * 3600 // Meta descarga el archivo cuando procesa; 24 h cubre los reintentos del día

export function createLoader(db: Db, storage: Storage) {
  /** La imagen de portada no va en post_target_media: se firma aparte. Si falta o no está lista, el reel no sale. */
  async function loadCoverUrl(options: Record<string, unknown>): Promise<string | null> {
    const cover = readCover(options)
    if (cover?.kind !== 'image') return null
    const { data, error } = await db
      .from('media_assets')
      .select('kind, publish_path, publish_mime, probed_at, probe_error, purged_at')
      .eq('id', cover.mediaId)
      .maybeSingle()
    if (error) throw error
    if (!data || data.kind !== 'image' || !data.probed_at || data.probe_error || data.purged_at || !data.publish_path || data.publish_mime !== 'image/jpeg') {
      throw new LoadError('content', 'La imagen de portada ya no existe o no está lista.')
    }
    return storage.presignGet(data.publish_path, URL_TTL_SEC)
  }

  return async function load(t: ClaimedRow): Promise<Loaded> {
    const [post, account, links] = await Promise.all([
      db.from('posts').select('base_caption, brands(name)').eq('id', t.post_id).single(),
      db.from('social_accounts').select('network, display_name, external_id, status, meta, access_token_secret_id').eq('id', t.social_account_id).single(),
      db.from('post_target_media').select('position, media_asset_id').eq('post_target_id', t.id).order('position'),
    ])
    for (const r of [post, account, links]) if (r.error) throw r.error

    const acc = account.data!
    if (acc.status !== 'active') throw new LoadError('account', 'La cuenta necesita reconectarse.')
    const token = acc.access_token_secret_id ? await readSecret(db, acc.access_token_secret_id) : null
    if (!token) throw new LoadError('account', 'No hay token guardado para la cuenta; hay que reconectarla.')

    const ids = (links.data ?? []).map((l) => l.media_asset_id)
    const { data: assets, error } = ids.length
      ? await db
          .from('media_assets')
          .select('id, kind, width, height, duration_sec, publish_path, publish_mime, publish_size_bytes, video_codec, probed_at, probe_error')
          .in('id', ids)
      : { data: [], error: null }
    if (error) throw error
    const byId = new Map((assets ?? []).map((a) => [a.id, a]))
    const ordered = ids.map((id) => byId.get(id))
    if (ordered.some((a) => !a || !a.probed_at || a.probe_error || !a.publish_path || !a.publish_mime)) {
      throw new LoadError('content', 'Un archivo todavía no está listo o no se pudo leer.')
    }

    const media: MediaInput[] = await Promise.all(
      ordered.map(async (a) => ({
        kind: a!.kind,
        mime: a!.publish_mime!,
        width: a!.width ?? 0,
        height: a!.height ?? 0,
        durationSec: a!.duration_sec === null ? null : Number(a!.duration_sec),
        sizeBytes: a!.publish_size_bytes ?? 0,
        videoCodec: a!.video_codec,
        url: await storage.presignGet(a!.publish_path!, URL_TTL_SEC),
      })),
    )
    const base = {
      format: t.format,
      caption: t.caption_override ?? post.data!.base_caption,
      options: (t.options ?? {}) as Record<string, unknown>,
    }
    const coverUrl = acc.network === 'instagram' && t.format === 'reel' ? await loadCoverUrl(base.options) : null
    const brandName = (post.data as { brands?: { name?: string } | null } | null)?.brands?.name ?? ''
    return {
      network: acc.network as Network,
      brandName,
      accountName: acc.display_name,
      postId: t.post_id,
      draft: { ...base, media: media.map(({ url: _url, ...m }) => m) },
      input: { ...base, options: coverUrl ? { ...base.options, coverUrl } : base.options, media },
      ctx: { accessToken: token, accountId: acc.external_id, meta: (acc.meta ?? {}) as Record<string, unknown> },
    }
  }
}
