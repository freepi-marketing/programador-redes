import { beforeEach, describe, expect, it } from 'vitest'
import { recordAccountRateLimit, resetDmPacerForTests, runWithDmPacing } from './pacer'

describe('runWithDmPacing', () => {
  beforeEach(() => resetDmPacerForTests())

  it('sends immediately on first DM and spaces consecutive DMs on the same account', async () => {
    let clock = 100_000
    const sleeps: number[] = []
    const sleep = async (ms: number) => {
      sleeps.push(ms)
      clock += ms
    }

    const r1 = await runWithDmPacing('acc-1', async () => ({ ok: true as const }), {
      now: () => clock,
      sleep,
      random: () => 0.5, // 10_000ms gap
    })
    expect(r1).toEqual({ ok: true })
    expect(sleeps).toEqual([])

    clock += 2_000
    const r2 = await runWithDmPacing('acc-1', async () => ({ ok: true as const }), {
      now: () => clock,
      sleep,
      random: () => 0.5,
    })
    expect(r2).toEqual({ ok: true })
    expect(sleeps).toEqual([8_000])
  })

  it('blocks sends during Meta rate-limit cooldown', async () => {
    const now = 500_000
    recordAccountRateLimit('acc-2', now)
    const res = await runWithDmPacing('acc-2', async () => ({ ok: true as const }), {
      now: () => now + 60_000,
    })
    expect(res).toMatchObject({ ok: false })
    expect((res as { ok: false; error: string }).error).toContain('Meta pidió pausa')
  })
})
