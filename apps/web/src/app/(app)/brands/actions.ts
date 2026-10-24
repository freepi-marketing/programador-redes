'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { parseBrandForm } from '@/lib/brands/schema'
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
