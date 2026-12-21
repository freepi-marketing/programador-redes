import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { GraphError } from '@programador/publishers'
import { resetAutoDmPacingForTests, sendCommentDms, sendStoryDms, type DmSender } from './auto-dms'

function fakeDb({
  commentRows = [],
  storyRows = [],
  account = {
    id: 'acc_1',
    network: 'instagram',
    external_id: 'ig_1',
    status: 'active',
    access_token_secret_id: 'sec_1',
    meta: {},
  },
}: {
  commentRows?: unknown[]
  storyRows?: unknown[]
  account?: Record<string, unknown> | null
}) {
  const finishes: Array<{ fn: string; args: Record<string, unknown> }> = []
  const updates: Array<{ table: string; patch: Record<string, unknown> }> = []
  const db = {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'claim_comment_dms') return { data: commentRows, error: null }
      if (fn === 'claim_story_dms') return { data: storyRows, error: null }
      finishes.push({ fn, args })
      return { data: null, error: null }
    }),
    from: vi.fn((table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: account, error: null }),
        }),
      }),
      update: (patch: Record<string, unknown>) => {
        updates.push({ table, patch })
        const chain = {
          eq: () => chain,
          then: (resolve: (v: { data: null; error: null }) => void) => resolve({ data: null, error: null }),
        }
        return chain
      },
    })),
  } as unknown as Db
  return { db, finishes, updates }
}

describe('sendCommentDms y sendStoryDms', () => {
  beforeEach(() => resetAutoDmPacingForTests())

  it('envía Private Reply con botones y cierra como sent', async () => {
    const { db, finishes } = fakeDb({
      commentRows: [
        {
          id: 'c_1',
          social_account_id: 'acc_1',
          external_comment_id: 'ext_c_1',
          auto_rule_id: 'r_1',
          dm_text: 'Hola Ana',
          dm_buttons: [{ title: 'Ver', url: 'https://example.com' }],
        },
      ],
    })
    const send = vi.fn<DmSender>(async () => ({ messageId: 'm_1' }))
    const sent = await sendCommentDms({ db, send, readToken: async () => 'tok_1' })
    expect(sent).toBe(1)
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        accountExternalId: 'ig_1',
        recipient: { comment_id: 'ext_c_1' },
        text: 'Hola Ana',
        buttons: [{ title: 'Ver', url: 'https://example.com' }],
      }),
    )
    expect(finishes).toEqual([{ fn: 'finish_comment_dm', args: { p_comment_id: 'c_1', p_outcome: 'sent', p_error: undefined } }])
  })

  it('reintenta ante límite de Meta, pausa la cuenta 15 min y omite el resto de esa cuenta en el lote', async () => {
    const { db, finishes, updates } = fakeDb({
      storyRows: [
        { id: 'e_1', social_account_id: 'acc_1', sender_igsid: 'u_1', rule_id: 'sr_1', dm_text: 'Gracias', dm_buttons: [] },
        { id: 'e_2', social_account_id: 'acc_1', sender_igsid: 'u_2', rule_id: 'sr_1', dm_text: 'Gracias', dm_buttons: [] },
      ],
    })
    const send = vi.fn<DmSender>().mockRejectedValueOnce(new GraphError('Rate limit', 400, 4))
    const sent = await sendStoryDms({ db, send, readToken: async () => 'tok_1' })
    expect(sent).toBe(0)
    expect(send).toHaveBeenCalledTimes(1)
    expect(updates[0]?.table).toBe('social_accounts')
    expect(typeof updates[0]?.patch.quota_high_until).toBe('string')
    expect(finishes[0]).toMatchObject({ fn: 'finish_story_dm', args: { p_event_id: 'e_1', p_outcome: 'retry' } })
    expect(finishes[1]).toMatchObject({ fn: 'finish_story_dm', args: { p_event_id: 'e_2', p_outcome: 'retry' } })
  })

  it('pasa a verify ante error 500 ambiguo', async () => {
    const { db, finishes } = fakeDb({
      storyRows: [
        { id: 'e_3', social_account_id: 'acc_1', sender_igsid: 'u_3', rule_id: 'sr_1', dm_text: 'Gracias', dm_buttons: [] },
      ],
    })
    const send = vi.fn<DmSender>().mockRejectedValueOnce(new GraphError('Internal', 500, 1))
    const sent = await sendStoryDms({ db, send, readToken: async () => 'tok_1' })
    expect(sent).toBe(0)
    expect(finishes[0]).toMatchObject({ fn: 'finish_story_dm', args: { p_event_id: 'e_3', p_outcome: 'verify' } })
  })

  it('marca needs_reconnect cuando Meta rechaza el token', async () => {
    const { db, finishes, updates } = fakeDb({
      commentRows: [
        { id: 'c_2', social_account_id: 'acc_1', external_comment_id: 'ext_c_2', auto_rule_id: 'r_1', dm_text: 'Hola', dm_buttons: [] },
      ],
    })
    const send = vi.fn<DmSender>().mockRejectedValueOnce(new GraphError('Invalid OAuth access token', 400, 190))
    const sent = await sendCommentDms({ db, send, readToken: async () => 'tok_secret' })
    expect(sent).toBe(0)
    expect(updates).toEqual([{ table: 'social_accounts', patch: { status: 'needs_reconnect' } }])
    expect(finishes[0]).toMatchObject({ fn: 'finish_comment_dm', args: { p_comment_id: 'c_2', p_outcome: 'failed' } })
  })

  it('espacia DMs consecutivos de la misma cuenta para evitar ráfagas', async () => {
    const { db } = fakeDb({
      commentRows: [
        { id: 'c_1', social_account_id: 'acc_1', external_comment_id: 'ext_1', auto_rule_id: 'r_1', dm_text: 'Hola 1', dm_buttons: [] },
        { id: 'c_2', social_account_id: 'acc_1', external_comment_id: 'ext_2', auto_rule_id: 'r_1', dm_text: 'Hola 2', dm_buttons: [] },
      ],
    })
    let clock = 100_000
    const sleeps: number[] = []
    const send = vi.fn<DmSender>(async () => ({ messageId: 'm_x' }))
    const sent = await sendCommentDms({
      db,
      send,
      readToken: async () => 'tok_1',
      now: () => clock,
      random: () => 0.5, // 25_000ms
      sleep: async (ms) => {
        sleeps.push(ms)
        clock += ms
      },
    })
    expect(sent).toBe(2)
    expect(sleeps).toEqual([25_000])
  })
})
