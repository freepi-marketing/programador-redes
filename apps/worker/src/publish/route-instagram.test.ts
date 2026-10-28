import { describe, expect, it, vi } from 'vitest'
import type { Publisher } from '@programador/publishers'
import { routeInstagram } from './route-instagram'

const fake = (name: string) => ({ network: 'instagram', formats: [], validate: () => [], publish: vi.fn(async () => ({ kind: 'done' as const, externalId: name, permalink: null })) }) as unknown as Publisher

describe('routeInstagram', () => {
  it('usa el publicador directo solo para cuentas conectadas con Instagram', async () => {
    const viaFacebook = fake('fb')
    const direct = fake('ig')
    const routed = routeInstagram(viaFacebook, direct)
    const target = {} as never
    await routed.publish(target, { accessToken: 'T', accountId: '1', meta: { login: 'instagram' } }, null)
    await routed.publish(target, { accessToken: 'T', accountId: '1', meta: { page_id: '9' } }, null)
    expect(direct.publish).toHaveBeenCalledTimes(1)
    expect(viaFacebook.publish).toHaveBeenCalledTimes(1)
  })
})
