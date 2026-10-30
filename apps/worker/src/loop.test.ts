import { describe, expect, it, vi } from 'vitest'
import { every, tick, inBackground } from './loop'

describe('tick', () => {
  it('corre todas las tareas aunque una falle', async () => {
    const order: string[] = []
    const log = { error: vi.fn() }
    await tick(
      [
        { name: 'a', run: async () => { order.push('a') } },
        { name: 'b', run: async () => { throw new Error('boom') } },
        { name: 'c', run: async () => { order.push('c') } },
      ],
      log,
    )
    expect(order).toEqual(['a', 'c'])
    expect(log.error).toHaveBeenCalledWith('[b]', expect.any(Error))
  })
})

describe('every', () => {
  it('corre la tarea como máximo una vez por intervalo', async () => {
    let clock = 0
    const run = vi.fn(async () => {})
    const task = every(1000, run, () => clock)
    await task()
    clock = 500
    await task()
    clock = 1000
    await task()
    expect(run).toHaveBeenCalledTimes(2)
  })
})

describe('inBackground', () => {
  it('no espera a la tarea, no la encima y registra su error', async () => {
    let finish!: () => void
    const run = vi.fn(() => new Promise<void>((resolve, reject) => { finish = () => (run.mock.calls.length === 2 ? reject(new Error('x')) : resolve()) }))
    const log = { error: vi.fn() }
    const task = inBackground('t', run, log)
    await task()
    await task()
    expect(run).toHaveBeenCalledTimes(1)
    finish()
    await new Promise((r) => setTimeout(r))
    await task()
    expect(run).toHaveBeenCalledTimes(2)
    finish()
    await new Promise((r) => setTimeout(r))
    expect(log.error).toHaveBeenCalledWith('[t]', expect.any(Error))
  })
})
