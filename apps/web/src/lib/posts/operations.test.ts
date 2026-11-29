import { describe, expect, it } from 'vitest'
import type { Db } from '@programador/db'
import { checkDraft, checkScheduleReady } from './operations'

function fakeDb(tables: Record<string, unknown[]>): Db {
  const query = (rows: unknown[]) => {
    const q = {
      select: () => q, eq: () => q, in: () => q, not: () => q,
      then: (resolve: (v: { data: unknown[]; error: null }) => void) => resolve({ data: rows, error: null }),
    }
    return q
  }
  return { from: (t: string) => query(tables[t] ?? []) } as unknown as Db
}

const image = { id: 'm1', kind: 'image', width: 1080, height: 1350, duration_sec: null, publish_mime: 'image/jpeg', publish_size_bytes: 1000, video_codec: null, probed_at: '2026-01-01', probe_error: null, purged_at: null }

describe('checkDraft', () => {
  it('pone el formato sugerido y devuelve los avisos por cuenta', async () => {
    const db = fakeDb({ social_accounts: [{ id: 'a1', network: 'instagram' }], media_assets: [image] })
    const result = await checkDraft(db, { brandId: 'b1', caption: 'Hola', mediaIds: ['m1'], targets: [{ accountId: 'a1' }] })
    expect(result).toMatchObject({ ok: true, targets: [{ accountId: 'a1', network: 'instagram', format: 'post', captionOverride: '' }] })
    if (result.ok) expect(Object.keys(result.issues)).toEqual(['a1'])
  })

  it('rechaza cuentas de otra marca, archivos que no existen y formatos que la red no acepta', async () => {
    const db = fakeDb({ social_accounts: [{ id: 'a1', network: 'instagram' }], media_assets: [image] })
    expect(await checkDraft(db, { brandId: 'b1', caption: '', mediaIds: [], targets: [{ accountId: 'otra' }] })).toEqual({ ok: false, error: 'Alguna cuenta no es de esta marca.' })
    expect(await checkDraft(db, { brandId: 'b1', caption: '', mediaIds: ['m9'], targets: [{ accountId: 'a1' }] })).toEqual({ ok: false, error: 'Algún archivo ya no existe en la biblioteca de la marca.' })
    expect(await checkDraft(db, { brandId: 'b1', caption: '', mediaIds: [], targets: [{ accountId: 'a1', format: 'short' }] })).toEqual({ ok: false, error: 'instagram no acepta el formato short.' })
  })

  it('rechaza la misma cuenta dos veces', async () => {
    const db = fakeDb({ social_accounts: [{ id: 'a1', network: 'instagram' }], media_assets: [image] })
    expect(await checkDraft(db, { brandId: 'b1', caption: '', mediaIds: [], targets: [{ accountId: 'a1' }, { accountId: 'a1', format: 'reel' }] }))
      .toEqual({ ok: false, error: 'Una cuenta está repetida.' })
  })
})

describe('checkScheduleReady', () => {
  it('rechaza sin cuentas', async () => {
    const db = fakeDb({ social_accounts: [{ id: 'a1', network: 'instagram' }], media_assets: [] })
    expect(await checkScheduleReady(db, { brandId: 'b1', caption: 'x', mediaIds: [], targets: [], cover: null }))
      .toEqual({ ok: false, error: 'Elige al menos una cuenta.' })
  })
  it('rechaza con avisos en rojo y devuelve los avisos', async () => {
    // Instagram sin archivos es un aviso en rojo.
    const db = fakeDb({ social_accounts: [{ id: 'a1', network: 'instagram' }], media_assets: [] })
    const r = await checkScheduleReady(db, { brandId: 'b1', caption: 'x', mediaIds: [], targets: [{ accountId: 'a1' }], cover: null })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).toBe('Corrige los avisos en rojo antes de programar.')
      expect(r.issues).toBeDefined()
    }
  })
})
