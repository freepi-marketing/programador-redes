import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { activityLine } from './claude-activity-line'

export interface ClaudeActivity { id: number; line: string; who: string; at: string; result: string }

export async function loadClaudeActivity(): Promise<ClaudeActivity[]> {
  const supabase = await createClient()
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data } = await supabase
    .from('claude_actions')
    .select('id, tool, result, error, user_email, created_at, brands(name)')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(50)
  return (data ?? []).map((a) => ({
    id: a.id,
    line: activityLine({ tool: a.tool, result: a.result, brand: (a.brands as { name: string } | null)?.name ?? null, error: a.error }),
    who: a.user_email,
    at: a.created_at,
    result: a.result,
  }))
}
