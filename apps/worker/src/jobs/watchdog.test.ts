import { describe, expect, it } from 'vitest'
import { createFailureWatch } from './watchdog'

function setup() {
  let clock = 0
  const sent: string[] = []
  const watch = createFailureWatch({ send: async (t) => { sent.push(t) }, now: () => clock, afterMs: 5 * 60_000 })
  let fail: Error | null = new Error('relation "x" does not exist')
  const task = watch('Publicar', async () => { if (fail) throw fail })
  return { sent, task, advance: (ms: number) => { clock += ms }, heal: () => { fail = null }, breakAgain: () => { fail = new Error('otra vez') } }
}

describe('createFailureWatch', () => {
  it('avisa una sola vez tras 5 minutos fallando y otra al volver', async () => {
    const s = setup()
    for (let i = 0; i < 5; i++) {
      await expect(s.task()).rejects.toThrow()
      s.advance(60_000)
    }
    expect(s.sent).toHaveLength(0)
    await expect(s.task()).rejects.toThrow()
    await expect(s.task()).rejects.toThrow()
    expect(s.sent).toHaveLength(1)
    expect(s.sent[0]).toContain('Publicar lleva 5 minutos fallando')
    expect(s.sent[0]).toContain('relation "x" does not exist')
    s.heal()
    await s.task()
    await s.task()
    expect(s.sent).toEqual([s.sent[0], '✅ Publicar volvió a funcionar.'])
  })

  it('un fallo suelto no avisa: la racha se reinicia al funcionar', async () => {
    const s = setup()
    await expect(s.task()).rejects.toThrow()
    s.advance(4 * 60_000)
    s.heal()
    await s.task()
    s.breakAgain()
    s.advance(2 * 60_000)
    await expect(s.task()).rejects.toThrow()
    expect(s.sent).toHaveLength(0)
  })

  it('si Telegram falla, la tarea no se entera', async () => {
    const watch = createFailureWatch({ send: async () => { throw new Error('sin red') }, now: () => 10 * 60_000, afterMs: 0 })
    await expect(watch('Publicar', async () => { throw new Error('x') })()).rejects.toThrow('x')
  })
})
