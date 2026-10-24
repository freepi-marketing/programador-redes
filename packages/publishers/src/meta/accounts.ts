import type { GraphClient } from './graph'

export interface MetaPage {
  id: string
  name: string
  pictureUrl: string | null
  pageToken: string
  instagram: { id: string; username: string; pictureUrl: string | null } | null
}

interface AccountsResponse {
  data: Array<{
    id: string
    name: string
    access_token: string
    picture?: { data?: { url?: string } }
    instagram_business_account?: { id: string; username?: string; profile_picture_url?: string }
  }>
  paging?: { cursors?: { after?: string }; next?: string }
}

const FIELDS = 'id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url}'

/** Páginas de Facebook que administra el usuario, cada una con su cuenta de IG Business vinculada (si tiene). */
export async function discoverMetaAccounts(client: GraphClient, userToken: string): Promise<MetaPage[]> {
  const pages: MetaPage[] = []
  let after: string | undefined
  do {
    const res = await client.get<AccountsResponse>('me/accounts', {
      access_token: userToken,
      fields: FIELDS,
      limit: 100,
      after,
    })
    for (const p of res.data) {
      const ig = p.instagram_business_account
      pages.push({
        id: p.id,
        name: p.name,
        pictureUrl: p.picture?.data?.url ?? null,
        pageToken: p.access_token,
        instagram: ig ? { id: ig.id, username: ig.username ?? ig.id, pictureUrl: ig.profile_picture_url ?? null } : null,
      })
    }
    after = res.paging?.next ? res.paging.cursors?.after : undefined
  } while (after)
  return pages
}
