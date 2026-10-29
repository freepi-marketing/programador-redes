'use server'

import { redirect } from 'next/navigation'
import { upsertSocialAccount } from '@programador/db'
import type { ZernioAccount } from '@programador/publishers'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'
import { listZernioTikTok, zernioEnabled, zernioKey } from '@/lib/zernio'

export async function connectTikTok(brandId: string, formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!isMember) redirect('/auth/signout')
  const { data: brand } = await supabase.from('brands').select('id').eq('id', brandId).maybeSingle()
  if (!brand) redirect('/brands')
  if (!zernioEnabled()) redirect(`/brands/${brandId}`)

  const selected = new Set(formData.getAll('selected').map(String))
  if (selected.size === 0) redirect(`/brands/${brandId}/connect/tiktok?error=vacio`)

  let zernio: ZernioAccount[]
  try {
    zernio = await listZernioTikTok()
  } catch (err) {
    console.error(`[connect/tiktok] no se pudo leer las cuentas de Zernio: ${err instanceof Error ? err.message : String(err)}`)
    redirect(`/brands/${brandId}/connect/tiktok?error=zernio`)
  }

  const service = createService()
  // Una cuenta de TikTok vive en una sola marca: se saltan las que ya están en otra.
  const { data: linked, error: linkedError } = await service
    .from('social_accounts')
    .select('external_id')
    .eq('network', 'tiktok')
    .neq('brand_id', brandId)
  if (linkedError) throw linkedError
  const elsewhere = new Set((linked ?? []).map((a) => a.external_id))

  // Solo se ligan cuentas que Zernio confirma; no se confía en lo que manda el formulario.
  const accounts = zernio.filter((a) => selected.has(a._id) && !elsewhere.has(a._id))
  for (const a of accounts) {
    const accountId = await upsertSocialAccount(service, {
      brandId, network: 'tiktok', externalId: a._id, displayName: `@${a.username}`,
      avatarUrl: a.profilePicture ?? null, accessToken: zernioKey(), scopes: [],
      meta: { via: 'zernio', username: a.username },
    })
    const { error } = await service.rpc('resume_account_targets', { p_account_id: accountId })
    if (error) console.error(`[connect/tiktok] no se pudieron reanudar los destinos de ${accountId}: ${error.message}`)
  }
  redirect(`/brands/${brandId}?connected=${accounts.length}`)
}
