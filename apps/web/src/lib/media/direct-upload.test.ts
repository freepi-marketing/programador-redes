import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { completeDirectUpload, DIRECT_UPLOAD_TTL_SEC, startDirectUpload, type DirectUploadDeps } from './direct-upload'
import { MAX_UPLOAD_BYTES } from './rules'

function fakeDeps(overrides?: {
  insertError?: { message: string } | null
  updateError?: { message: string } | null
  presignPut?: ReturnType<typeof vi.fn>
  head?: ReturnType<typeof vi.fn>
  remove?: ReturnType<typeof vi.fn>
}) {
  const insert = vi.fn().mockResolvedValue({ error: overrides?.insertError ?? null })
  const delEq = vi.fn().mockResolvedValue({ error: null })
  const del = vi.fn().mockReturnValue({ eq: delEq })
  const updateIs = vi.fn().mockResolvedValue({ error: overrides?.updateError ?? null })
  const updateEq = vi.fn().mockReturnValue({ is: updateIs })
  const update = vi.fn().mockReturnValue({ eq: updateEq })
  const from = vi.fn().mockReturnValue({ insert, delete: del, update })

  const storage = {
    presignPut: overrides?.presignPut ?? vi.fn().mockResolvedValue('https://r2.example/signed-put'),
    head: overrides?.head ?? vi.fn().mockResolvedValue({ size: 2048, contentType: 'video/mp4' }),
    remove: overrides?.remove ?? vi.fn().mockResolvedValue(undefined),
  }

  const deps: DirectUploadDeps = {
    storage: storage as unknown as DirectUploadDeps['storage'],
    service: { from } as unknown as Db,
  }

  return { deps, storage, insert, delEq, update, updateEq, updateIs }
}

describe('startDirectUpload', () => {
  it('registra el asset pendiente y devuelve URL firmada PUT para video válido', async () => {
    const { deps, storage, insert } = fakeDeps()
    const res = await startDirectUpload(deps, {
      brandId: 'brand-1',
      filename: 'Reel Verano 2026!.MP4',
      mime: 'video/mp4',
      sizeBytes: 12_345_678,
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.name).toBe('reel-verano-2026.mp4')
    expect(res.kind).toBe('video')
    expect(res.mime).toBe('video/mp4')
    expect(res.uploadUrl).toBe('https://r2.example/signed-put')
    expect(res.expiresInSec).toBe(DIRECT_UPLOAD_TTL_SEC)

    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      id: res.assetId,
      brand_id: 'brand-1',
      storage_path: `brand-1/${res.assetId}/reel-verano-2026.mp4`,
      kind: 'video',
      mime: 'video/mp4',
      size_bytes: 12_345_678,
      upload_id: null,
    }))
    expect(storage.presignPut).toHaveBeenCalledWith(
      `brand-1/${res.assetId}/reel-verano-2026.mp4`,
      'video/mp4',
      12_345_678,
      DIRECT_UPLOAD_TTL_SEC,
    )
  })

  it('rechaza formatos no soportados o tamaños fuera de límite sin tocar R2 ni BD', async () => {
    const { deps, storage, insert } = fakeDeps()
    const badMime = await startDirectUpload(deps, { brandId: 'b1', filename: 'a.gif', mime: 'image/gif', sizeBytes: 100 })
    const badSize = await startDirectUpload(deps, { brandId: 'b1', filename: 'a.mp4', mime: 'video/mp4', sizeBytes: MAX_UPLOAD_BYTES + 1 })

    expect(badMime).toEqual({ ok: false, error: 'Formato no soportado. Usa JPG, PNG, MP4 o MOV.' })
    expect(badSize).toEqual({ ok: false, error: 'El archivo pesa más de 1 GB.' })
    expect(insert).not.toHaveBeenCalled()
    expect(storage.presignPut).not.toHaveBeenCalled()
  })

  it('limpia la fila pendiente si falla presignPut', async () => {
    const { deps, delEq } = fakeDeps({ presignPut: vi.fn().mockRejectedValue(new Error('r2 down')) })
    const res = await startDirectUpload(deps, { brandId: 'b1', filename: 'foto.jpg', mime: 'image/jpeg', sizeBytes: 5000 })

    expect(res).toEqual({ ok: false, error: 'No se pudo generar el enlace de subida.' })
    expect(delEq).toHaveBeenCalledWith('id', expect.any(String))
  })
})

describe('completeDirectUpload', () => {
  it('verifica tamaño real en R2 y marca uploaded_at', async () => {
    const { deps, storage, update, updateEq, updateIs } = fakeDeps({
      head: vi.fn().mockResolvedValue({ size: 4_500_000, contentType: 'image/png' }),
    })

    const res = await completeDirectUpload(deps, {
      id: 'asset-1',
      storagePath: 'brand-1/asset-1/portada.png',
      kind: 'image',
    })

    expect(res).toEqual({ ok: true, assetId: 'asset-1', name: 'portada.png', kind: 'image', sizeBytes: 4_500_000 })
    expect(storage.head).toHaveBeenCalledWith('brand-1/asset-1/portada.png')
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ size_bytes: 4_500_000, uploaded_at: expect.any(String) }))
    expect(updateEq).toHaveBeenCalledWith('id', 'asset-1')
    expect(updateIs).toHaveBeenCalledWith('uploaded_at', null)
  })

  it('si el archivo aún no llegó a R2, devuelve error sin borrar el registro pendiente', async () => {
    const { deps, delEq, storage } = fakeDeps({ head: vi.fn().mockResolvedValue(null) })
    const res = await completeDirectUpload(deps, { id: 'asset-1', storagePath: 'b1/asset-1/v.mp4', kind: 'video' })

    expect(res.ok).toBe(false)
    expect(delEq).not.toHaveBeenCalled()
    expect(storage.remove).not.toHaveBeenCalled()
  })

  it('si el objeto real en R2 excede 1 GB, lo borra de R2 y de BD', async () => {
    const { deps, delEq, storage } = fakeDeps({
      head: vi.fn().mockResolvedValue({ size: MAX_UPLOAD_BYTES + 10, contentType: 'video/mp4' }),
    })
    const res = await completeDirectUpload(deps, { id: 'asset-1', storagePath: 'b1/asset-1/v.mp4', kind: 'video' })

    expect(res).toEqual({ ok: false, error: 'El archivo pesa más de 1 GB.' })
    expect(storage.remove).toHaveBeenCalledWith('b1/asset-1/v.mp4')
    expect(delEq).toHaveBeenCalledWith('id', 'asset-1')
  })

  it('si el objeto real en R2 está vacío (0 bytes), lo borra de R2 y de BD', async () => {
    const { deps, delEq, storage } = fakeDeps({
      head: vi.fn().mockResolvedValue({ size: 0, contentType: 'image/jpeg' }),
    })
    const res = await completeDirectUpload(deps, { id: 'asset-1', storagePath: 'b1/asset-1/f.jpg', kind: 'image' })

    expect(res).toEqual({ ok: false, error: 'El archivo subido está vacío.' })
    expect(storage.remove).toHaveBeenCalledWith('b1/asset-1/f.jpg')
    expect(delEq).toHaveBeenCalledWith('id', 'asset-1')
  })
})
