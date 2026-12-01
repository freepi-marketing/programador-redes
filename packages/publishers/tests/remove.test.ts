import { describe, expect, it, vi } from 'vitest'
import { GraphError, type GraphClient } from '../src/meta/graph'
import { LinkedInError } from '../src/linkedin/api'
import { createLinkedInRemover, createMetaRemover } from '../src/remove'

const ctx = { accessToken: 'tok', accountId: 'page', meta: {} }
const graphWith = (impl: () => Promise<unknown>) => ({ delete: vi.fn(impl) }) as unknown as GraphClient

describe('createMetaRemover', () => {
  it('borra con el token de la cuenta', async () => {
    const graph = graphWith(async () => ({ success: true }))
    expect(await createMetaRemover(graph, 'facebook').remove('123_456', ctx)).toEqual({ kind: 'removed' })
    expect(graph.delete).toHaveBeenCalledWith('123_456', { access_token: 'tok' })
  })

  it('si ya no existe, cuenta como eliminada', async () => {
    const graph = graphWith(async () => { throw new GraphError('Unsupported delete request', 400, 100, 33) })
    expect(await createMetaRemover(graph, 'instagram').remove('1', ctx)).toEqual({ kind: 'removed' })
  })

  it('temporal se reintenta; token malo no', async () => {
    const busy = graphWith(async () => { throw new GraphError('x', 500, 2) })
    expect(await createMetaRemover(busy, 'facebook').remove('1', ctx)).toMatchObject({ kind: 'error', transient: true })
    const token = graphWith(async () => { throw new GraphError('x', 400, 190) })
    expect(await createMetaRemover(token, 'facebook').remove('1', ctx)).toMatchObject({ kind: 'error', transient: false })
  })
})

describe('createLinkedInRemover', () => {
  it('borra, y un 404 cuenta como eliminada', async () => {
    const ok = createLinkedInRemover(() => ({ deletePost: async () => {} }))
    expect(await ok.remove('urn:li:share:1', ctx)).toEqual({ kind: 'removed' })
    const gone = createLinkedInRemover(() => ({ deletePost: async () => { throw new LinkedInError('no', 404) } }))
    expect(await gone.remove('urn:li:share:1', ctx)).toEqual({ kind: 'removed' })
  })

  it('401 pide reconectar; sin respuesta se reintenta', async () => {
    const denied = createLinkedInRemover(() => ({ deletePost: async () => { throw new LinkedInError('no', 401) } }))
    expect(await denied.remove('u', ctx)).toMatchObject({ kind: 'error', transient: false })
    const down = createLinkedInRemover(() => ({ deletePost: async () => { throw new LinkedInError('sin respuesta', null) } }))
    expect(await down.remove('u', ctx)).toMatchObject({ kind: 'error', transient: true })
  })
})
