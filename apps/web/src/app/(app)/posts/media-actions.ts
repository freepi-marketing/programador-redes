'use server'

import { loadCollaboratorSuggestions, loadMediaByIds, type LibraryItem } from '@/lib/posts/queries'

/** Estado actual de archivos recién subidos (RLS limita a las marcas del equipo). */
export async function refreshMedia(brandId: string, ids: string[]): Promise<LibraryItem[]> {
  return loadMediaByIds(brandId, ids.slice(0, 20))
}

/** Colaboradores de Instagram más usados de la marca (RLS limita a las marcas del equipo). */
export async function collaboratorSuggestions(brandId: string): Promise<string[]> {
  return loadCollaboratorSuggestions(brandId)
}
