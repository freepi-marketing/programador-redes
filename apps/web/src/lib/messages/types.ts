export const DM_WINDOW_MS = 24 * 3_600_000
export const DM_TEXT_LIMIT = 1000

export function isDmWindowOpen(lastInboundAt: string | null, now = Date.now()): boolean {
  if (!lastInboundAt) return false
  return now - new Date(lastInboundAt).getTime() <= DM_WINDOW_MS
}

export function dmWindowRemainingHours(lastInboundAt: string | null, now = Date.now()): number {
  if (!lastInboundAt) return 0
  const ms = DM_WINDOW_MS - (now - new Date(lastInboundAt).getTime())
  return ms > 0 ? Math.ceil(ms / 3_600_000) : 0
}

export function participantDisplay(name: string | null, id: string): string {
  if (name && name.trim()) return name.trim()
  return `Usuario …${id.slice(-6)}`
}

export interface DmConversationRow {
  id: string
  social_account_id: string
  brand_id: string
  network: 'instagram' | 'facebook'
  participant_id: string
  participant_name: string | null
  status: 'new' | 'read' | 'answered'
  last_message_at: string
  last_inbound_at: string | null
  last_message_preview: string
  unread_count: number
}

export interface DmMessageRow {
  id: string
  conversation_id: string
  direction: 'inbound' | 'outbound'
  text: string
  attachment_type: string | null
  sent_at: string
}
