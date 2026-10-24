import { describe, expect, it, vi } from 'vitest'
import { every, tick } from './loop'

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
