import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import type { ReplyResult } from '@programador/comments'
import { outcomeOf, sendAutoReplies, type AutoReply } from './auto-replies'

function fakeDb(rows: { id: string; auto_rule_id: string | null; auto_reply_text: string | null }[]) {
  const finished: { p_comment_id: string; p_outcome: string; p_error?: string }[] = []
  const db = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'claim_auto_replies') return { data: rows, error: null }
      finished.push(args as (typeof finished)[number])
      return { data: null, error: null }
    }),
  }
  return { db: db as unknown as Db, finished }
}

describe('outcomeOf', () => {
  it('traduce cada resultado', () => {
    expect(outcomeOf({ ok: true })).toBe('sent')
    expect(outcomeOf({ ok: true, warning: 'x' })).toBe('sent')
    expect(outcomeOf({ ok: false, error: 'x', alreadyAnswered: true })).toBe('answered')
    expect(outcomeOf({ ok: false, error: 'x', verify: true })).toBe('verify')
    expect(outcomeOf({ ok: false, error: 'x', retry: true })).toBe('retry')
    expect(outcomeOf({ ok: false, error: 'x' })).toBe('failed')
  })
})

describe('sendAutoReplies', () => {
  it('envía cada uno con su texto y regla, y cierra con el resultado', async () => {
    const fake = fakeDb([{ id: 'a', auto_rule_id: 'r', auto_reply_text: 'Hola' }, { id: 'b', auto_rule_id: 'r', auto_reply_text: 'Hola' }])
    const reply = vi.fn<AutoReply>(async ({ commentId }): Promise<ReplyResult> => (commentId === 'a' ? { ok: true } : { ok: false, error: 'La red rechazó la respuesta: x' }))
    expect(await sendAutoReplies({ db: fake.db, reply })).toBe(1)
    expect(reply).toHaveBeenCalledWith({ commentId: 'a', text: 'Hola', ruleId: 'r' })
    expect(fake.finished).toEqual([
      { p_comment_id: 'a', p_outcome: 'sent' },
      { p_comment_id: 'b', p_outcome: 'failed', p_error: 'La red rechazó la respuesta: x' },
    ])
  })

  it('una excepción inesperada queda para revisar y no detiene a los demás; no registra textos', async () => {
    const fake = fakeDb([{ id: 'a', auto_rule_id: 'r', auto_reply_text: 'SECRETO' }, { id: 'b', auto_rule_id: 'r', auto_reply_text: 'Hola' }])
    const log = { error: vi.fn() }
    const reply = vi.fn<AutoReply>(async ({ commentId }) => { if (commentId === 'a') throw new Error('boom'); return { ok: true } })
    await sendAutoReplies({ db: fake.db, reply, log })
    expect(fake.finished.map((f) => f.p_outcome)).toEqual(['verify', 'sent'])
    expect(JSON.stringify(log.error.mock.calls)).not.toContain('SECRETO')
  })

  it('sin texto no envía nada y lo marca fallido', async () => {
    const fake = fakeDb([{ id: 'a', auto_rule_id: 'r', auto_reply_text: null }])
    const reply = vi.fn<AutoReply>()
    await sendAutoReplies({ db: fake.db, reply })
    expect(reply).not.toHaveBeenCalled()
    expect(fake.finished[0]).toMatchObject({ p_outcome: 'failed' })
  })
})
