import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { GraphError, type AdLink } from '@programador/publishers'
import { syncAdPosts } from './sync-ad-posts'
import { fakeTables } from './fake-tables.test-helper'

const monitor = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('@programador/publishers', async (load) => ({ ...(await load<object>()), adMonitor: () => monitor.current }))

const now = new Date('2026-11-01T15:00:00Z')
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
type Row = Record<string, unknown>

const adAcc = (id: string, extra: Row = {}): Row => ({ id, brand_id: `b-${id}`, external_id: 'act_1', status: 'active', access_token_secret_id: `s-${id}`, rate_limited_until: null, created_at: `2026-01-0${id}T00:00:00Z`, ...extra })
const social = (id: string, network: string, external: string, extra: Row = {}): Row => ({ id, brand_id: `b-${id}`, network, external_id: external, display_name: 'x', meta: {}, status: 'active', access_token_secret_id: `s-${id}`, comments_synced_at: null, created_at: '2026-01-01T00:00:00Z', quota_high_until: null, ...extra })
const link = (adId: string, extra: Partial<AdLink> = {}): AdLink => ({ adId, name: `Anuncio ${adId}`, effectiveStatus: 'ACTIVE', createdTime: ago(100), storyId: null, instagramMediaId: null, instagramUserId: null, ...extra })

function makeMonitor(active: AdLink[], withSpend: string[] = [], byIds: AdLink[] = []) {
  return {
    overQuota: vi.fn(() => false),
    activeAds: vi.fn(async () => active),
    adsWithRecentSpend: vi.fn(async () => withSpend),
    adsByIds: vi.fn(async () => byIds),
  }
}
const readers = vi.fn(() => ({ ownerOf: async () => null })) as never
const run = (db: Db, r = readers) => syncAdPosts({ db, graph: {} as never, readers: r }, now)

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('syncAdPosts', () => {
  it('registra el oscuro en la cuenta dueña y da la marca', async () => {
    monitor.current = makeMonitor([link('a1', { storyId: '55_77' }), link('a2', { instagramMediaId: 'm1', instagramUserId: 'ig1' })])
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], social_accounts: [social('f', 'facebook', '55'), social('i', 'instagram', 'ig1')] })
    await run(db)
    expect(data.comment_posts).toEqual(expect.arrayContaining([
      expect.objectContaining({ social_account_id: 'f', brand_id: 'b-f', external_post_id: '55_77', is_ad: true, ad_name: 'Anuncio a1', ad_seen_at: now.toISOString(), published_at: ago(100) }),
      expect.objectContaining({ social_account_id: 'i', external_post_id: 'm1', ad_name: 'Anuncio a2' }),
    ]))
    expect(data.ad_post_scans![0]).toMatchObject({ ads_ok: 2, ads_no_id: 0, ads_no_account: 0 })
  })

  it('un orgánico promocionado no se duplica y conserva sus datos', async () => {
    monitor.current = makeMonitor([link('a1', { storyId: '55_77' })])
    const organic = { social_account_id: 'f', brand_id: 'b-f', external_post_id: '55_77', published_at: ago(500), caption: 'Original', seen_count: 4, is_ad: false, ad_name: null }
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], social_accounts: [social('f', 'facebook', '55')], comment_posts: [organic] })
    await run(db)
    expect(data.comment_posts).toHaveLength(1)
    expect(data.comment_posts![0]).toMatchObject({ caption: 'Original', seen_count: 4, published_at: ago(500), is_ad: true, ad_name: 'Anuncio a1' })
  })

  it('usa la fila canónica: una cuenta en dos marcas no duplica', async () => {
    monitor.current = makeMonitor([link('a1', { storyId: '55_77' })])
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], social_accounts: [social('nueva', 'facebook', '55', { created_at: '2026-06-01T00:00:00Z' }), social('vieja', 'facebook', '55')] })
    await run(db)
    expect(data.comment_posts!.map((p) => p.social_account_id)).toEqual(['vieja'])
  })

  it('sin ids o sin cuenta conectada: cuenta y no lee', async () => {
    monitor.current = makeMonitor([link('hist'), link('ajeno', { storyId: '99_1' })])
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], social_accounts: [social('f', 'facebook', '55')] })
    await run(db)
    expect(data.comment_posts ?? []).toEqual([])
    expect(data.ad_post_scans![0]).toMatchObject({ ads_ok: 0, ads_no_id: 1, ads_no_account: 1 })
  })

  it('una cuenta en tres marcas se lee una vez, con el token más viejo', async () => {
    const m = makeMonitor([])
    monitor.current = m
    const { db, secretReads } = fakeTables({ ad_accounts: [adAcc('3'), adAcc('1'), adAcc('2')], social_accounts: [] })
    await run(db)
    expect(m.activeAds).toHaveBeenCalledTimes(1)
    expect(secretReads).toEqual(['s-1'])
  })

  it('pausados con gasto se piden una vez y luego salen del caché', async () => {
    const m = makeMonitor([], ['p1'], [link('p1', { effectiveStatus: 'PAUSED', storyId: '55_1' })])
    monitor.current = m
    const first = fakeTables({ ad_accounts: [adAcc('1')], social_accounts: [social('f', 'facebook', '55')] })
    await run(first.db)
    expect(m.adsByIds).toHaveBeenCalledWith(['p1'])
    expect(first.data.comment_posts![0]).toMatchObject({ external_post_id: '55_1' })

    const cached = { ad_account_external_id: 'act_1', ad_id: 'p1', ad_name: 'P', effective_status: 'PAUSED', created_time: ago(100), story_id: '55_1', instagram_media_id: null, instagram_user_id: null, mapping: 'ok', has_recent_spend: true, checked_at: ago(2) }
    const m2 = makeMonitor([], ['p1'])
    monitor.current = m2
    const second = fakeTables({ ad_accounts: [adAcc('1')], social_accounts: [social('f', 'facebook', '55')], ad_post_links: [cached] })
    await run(second.db)
    expect(m2.adsByIds).not.toHaveBeenCalled()
    expect(second.data.ad_post_links![0]).toMatchObject({ checked_at: ago(2) })
    expect(second.data.comment_posts![0]).toMatchObject({ external_post_id: '55_1' })
  })

  it('ni repite antes de una hora; el gasto de 30 días va cada 6 h', async () => {
    const m = makeMonitor([])
    monitor.current = m
    const recent = fakeTables({ ad_accounts: [adAcc('1')], social_accounts: [], ad_post_scans: [{ ad_account_external_id: 'act_1', scanned_at: ago(0.5), spend_checked_at: ago(1) }] })
    await run(recent.db)
    expect(m.activeAds).not.toHaveBeenCalled()
    const hour = fakeTables({ ad_accounts: [adAcc('1')], social_accounts: [], ad_post_scans: [{ ad_account_external_id: 'act_1', scanned_at: ago(1), spend_checked_at: ago(1) }] })
    await run(hour.db)
    expect(m.activeAds).toHaveBeenCalledTimes(1)
    expect(m.adsWithRecentSpend).not.toHaveBeenCalled()
  })

  it('en espera no llama', async () => {
    const m = makeMonitor([])
    monitor.current = m
    const { db } = fakeTables({ ad_accounts: [adAcc('1'), adAcc('2', { rate_limited_until: ago(-1) })], social_accounts: [] })
    await run(db)
    expect(m.activeAds).not.toHaveBeenCalled()
  })

  it('límite de Meta: pausa todas las filas de la cuenta', async () => {
    const m = makeMonitor([])
    m.activeAds = vi.fn(async () => { throw new GraphError('x', 400, 17) })
    monitor.current = m
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1'), adAcc('2')], social_accounts: [] })
    await run(db)
    expect(data.ad_accounts!.every((a) => a.rate_limited_until === new Date(now.getTime() + 15 * 60_000).toISOString())).toBe(true)
  })

  it('token rechazado: esa fila pide reconectar y se prueba la siguiente', async () => {
    const m = makeMonitor([])
    m.activeAds = vi.fn().mockRejectedValueOnce(new GraphError('x', 400, 190)).mockResolvedValue([])
    monitor.current = m
    const { db, data, secretReads } = fakeTables({ ad_accounts: [adAcc('1'), adAcc('2')], social_accounts: [] })
    await run(db)
    expect(secretReads).toEqual(['s-1', 's-2'])
    expect(data.ad_accounts!.find((a) => a.id === '1')!.status).toBe('needs_reconnect')
    expect(data.ad_accounts!.find((a) => a.id === '2')!.status).toBe('active')
  })

  it('el error guardado no lleva el token', async () => {
    const m = makeMonitor([])
    m.activeAds = vi.fn(async () => { throw new Error('fallo con token-s-1 adentro') })
    monitor.current = m
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], social_accounts: [] })
    await run(db)
    expect(data.ad_post_scans![0]!.error).not.toContain('token-s-1')
  })

  it('Instagram sin dueño en el creativo: solo vale si Meta confirma', async () => {
    monitor.current = makeMonitor([link('a1', { instagramMediaId: 'm1' })])
    const owner = vi.fn(async () => 'ig2')
    const r = vi.fn((account: { external_id: string }) => ({ ownerOf: account.external_id === 'ig1' ? async () => 'otro' : owner })) as never
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], social_accounts: [social('i1', 'instagram', 'ig1'), social('i2', 'instagram', 'ig2')] })
    await run(db, r)
    expect(data.comment_posts![0]).toMatchObject({ social_account_id: 'i2', external_post_id: 'm1' })
  })
})
