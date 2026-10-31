import 'server-only'
import { serverEnv } from '@/lib/env'

export function notionToken(): string | null {
  return serverEnv().NOTION_TOKEN ?? null
}
