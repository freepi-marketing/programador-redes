'use server'

import { revalidatePath } from 'next/cache'
import { randomUUID } from 'node:crypto'
import { redirect } from 'next/navigation'
import { parseBrandForm } from '@/lib/brands/schema'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'

export type BrandFormState = { error?: string; saved?: boolean }

export async function createBrand(_prev: BrandFormState, formData: FormData): Promise<BrandFormState> {
  const parsed = parseBrandForm(formData)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const supabase = await createClient()
  const { data, error } = await supabase.from('brands').insert(parsed.data).select('id').single()
  if (error) return { error: 'No se pudo guardar la marca.' }
  revalidatePath('/brands')
  redirect(`/brands/${data.id}`)
}

export async function updateBrand(brandId: string, _prev: BrandFormState, formData: FormData): Promise<BrandFormState> {
  const parsed = parseBrandForm(formData)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const supabase = await createClient()
  const { error } = await supabase.from('brands').update(parsed.data).eq('id', brandId)
  if (error) return { error: 'No se pudo guardar la marca.' }
  revalidatePath('/brands')
  revalidatePath(`/brands/${brandId}`)
  return { saved: true }
}

// Igual que el límite de la columna en la base.
const VOICE_GUIDE_MAX = 20_000

/** Guía de voz que usa "Sugerir con IA". */
export async function updateVoiceGuide(brandId: string, _prev: BrandFormState, formData: FormData): Promise<BrandFormState> {
  const guide = String(formData.get('voice_guide') ?? '').trim()
  if ([...guide].length > VOICE_GUIDE_MAX) return { error: `La guía puede tener hasta ${VOICE_GUIDE_MAX.toLocaleString('es-MX')} caracteres.` }
  const supabase = await createClient()
  const { data, error } = await supabase.from('brands').update({ voice_guide: guide }).eq('id', brandId).select('id')
  if (error || !data?.length) return { error: 'No se pudo guardar la guía.' }
  revalidatePath(`/brands/${brandId}`)
  return { saved: true }
}

const LOGO_MIMES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png' }
const LOGO_MAX_BYTES = 5 * 1024 * 1024

export async function startLogoUpload(brandId: string, mime: string, size: number): Promise<{ key: string; uploadId: string; url: string } | { error: string }> {
  const ext = LOGO_MIMES[mime]
  if (!ext) return { error: 'El logo debe ser JPG o PNG.' }
  if (size <= 0 || size > LOGO_MAX_BYTES) return { error: 'El logo debe pesar hasta 5 MB.' }
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('id').eq('id', brandId).maybeSingle()
  if (!brand) return { error: 'Marca no encontrada.' }
  const storage = mediaStorage()
  const key = `logos/${brand.id}/${randomUUID()}.${ext}`
  const uploadId = await storage.startMultipart(key, mime)
  const [part] = await storage.presignParts(key, uploadId, 1)
  return { key, uploadId, url: part.url }
}

export async function completeLogoUpload(brandId: string, key: string, uploadId: string, etag: string): Promise<{ ok: true } | { error: string }> {
  if (!/^logos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png)$/.test(key) || !key.startsWith(`logos/${brandId}/`)) return { error: 'Subida inválida.' }
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('id').eq('id', brandId).maybeSingle()
  if (!brand) return { error: 'Marca no encontrada.' }
  const storage = mediaStorage()
  try {
    await storage.completeMultipart(key, uploadId, [{ partNumber: 1, etag }])
  } catch {
    return { error: 'No se pudo cerrar la subida del logo.' }
  }
  // El tamaño y el tipo declarados por el navegador no cuentan: se revisa el objeto real.
  const head = await storage.head(key)
  if (!head || head.size === 0 || head.size > LOGO_MAX_BYTES || !head.contentType || !LOGO_MIMES[head.contentType]) {
    await storage.remove(key).catch(() => undefined)
    return { error: 'El logo debe ser JPG o PNG de hasta 5 MB.' }
  }
  const { data: updated, error } = await supabase.from('brands').update({ logo_path: key }).eq('id', brandId).select('id')
  if (error || !updated?.length) {
    await storage.remove(key).catch(() => undefined)
    return { error: 'No se pudo guardar el logo.' }
  }
  revalidatePath(`/brands/${brandId}`)
  revalidatePath('/brands')
  return { ok: true }
}
