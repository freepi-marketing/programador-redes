import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { readInbox, type InboxFilters } from './inbox'

export type { InboxAccount, InboxPost } from './inbox'

export async function countNewComments(): Promise<number> {
  const supabase = await createClient()
  const { data } = await supabase.rpc('count_new_comments')
  return Number(data ?? 0)
}

export async function loadInbox(filters: InboxFilters) {
  return readInbox(await createClient(), filters)
}
