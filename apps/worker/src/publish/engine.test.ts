import { describe, expect, it, vi } from 'vitest'
import type { Publisher, PublishResult } from '@programador/publishers'
import { LoadError, MAX_ATTEMPTS, processTarget, type Claimed, type Loaded, type Store } from './engine'

const claimed = (over: Partial<Claimed> = {}): Claimed => ({
  id: 'T1', lease_token: 'L1', attempts: 0, checkpoint: null, social_account_id: 'A1', ...over,
})
const loaded: Loaded = {
  network: 'instagram',
  draft: { format: 'post', caption: 'Hola', options: {}, media: [] },
  input: { format: 'post', caption: 'Hola', options: {}, media: [] },
  ctx: { accessToken: 'TOKEN', accountId: '1784', meta: {} },
}

function fakeStore(held = true): Store & { calls: string[] } {
  const calls: string[] = []
  const rec = (name: string) => vi.fn(async (...args: unknown[]) => {
    calls.push(`${name} ${JSON.stringify(args.slice(1))}`)
    return held
  })
  return {
    calls,
    saveCheckpoint: rec('checkpoint'),
    markPublished: rec('published'),
    markWaiting: rec('waiting'),
    markRetry: rec('retry'),
    markFailed: rec('failed'),
    pauseAccount: rec('pause'),
    extendLease: rec('extend'),
    logEvent: vi.fn(async () => {}),
  }
}

function publisher(results: PublishResult[], issues: Publisher['validate'] = () => []): Publisher {
  const queue = [...results]
  return { network: 'instagram', formats: ['post'], validate: issues, publish: vi.fn(async () => queue.shift()!) }
}

const deps = (store: Store, pub: Publisher, load: (t: Claimed) => Promise<Loaded> = async () => loaded) => ({
  load, store, publishers: { instagram: pub },
})

describe('processTarget', () => {
  it('encadena pasos inmediatos guardando el checkpoint y publica', async () => {
    const store = fakeStore()
    const pub = publisher([
      { kind: 'pending', checkpoint: { step: 'container', containerId: 'C1', polls: 0 }, retryInSec: 0 },
      { kind: 'pending', checkpoint: { step: 'published', mediaId: 'M1' }, retryInSec: 0 },
      { kind: 'done', externalId: 'M1', permalink: 'p' },
    ])
    expect(await processTarget(claimed(), deps(store, pub))).toBe('published')
    expect(store.calls).toEqual([
      'checkpoint [{"step":"container","containerId":"C1","polls":0}]',
      'extend []',
      'checkpoint [{"step":"published","mediaId":"M1"}]',
      'extend []',
      'published ["M1","p"]',
    ])
    expect(pub.publish).toHaveBeenLastCalledWith(loaded.input, loaded.ctx, { step: 'published', mediaId: 'M1' })
  })

  it('reanuda desde el checkpoint guardado', async () => {
    const pub = publisher([{ kind: 'done', externalId: 'M1', permalink: null }])
    await processTarget(claimed({ checkpoint: { step: 'published', mediaId: 'M1' } }), deps(fakeStore(), pub))
    expect(pub.publish).toHaveBeenCalledWith(loaded.input, loaded.ctx, { step: 'published', mediaId: 'M1' })
  })

  it('si hay que esperar, suelta el destino con su checkpoint', async () => {
    const store = fakeStore()
    const pub = publisher([{ kind: 'pending', checkpoint: { step: 'container', containerId: 'C1', polls: 1 }, retryInSec: 30 }])
    expect(await processTarget(claimed(), deps(store, pub))).toBe('waiting')
    expect(store.calls).toEqual(['waiting [{"step":"container","containerId":"C1","polls":1},30]'])
  })

  it('un error temporal se reintenta con espera creciente y conserva el checkpoint', async () => {
    const store = fakeStore()
    const pub = publisher([{ kind: 'error', category: 'transient', message: 'Falla temporal' }])
    expect(await processTarget(claimed({ attempts: 1, checkpoint: { step: 'x' } }), deps(store, pub))).toBe('retry')
    expect(store.calls).toEqual(['retry [2,300,{"step":"x"},"Falla temporal"]'])
  })

  it('un error que pide empezar de nuevo borra el checkpoint y respeta la espera de Meta', async () => {
    const store = fakeStore()
    const pub = publisher([{ kind: 'error', category: 'transient', message: 'Venció', restart: true, retryInSec: 3600 }])
    await processTarget(claimed({ checkpoint: { step: 'x' } }), deps(store, pub))
    expect(store.calls).toEqual(['retry [1,3600,null,"Venció"]'])
  })

  it(`al ${MAX_ATTEMPTS}º intento fallido se da por perdido`, async () => {
    const store = fakeStore()
    const pub = publisher([{ kind: 'error', category: 'transient', message: 'Falla temporal' }])
    expect(await processTarget(claimed({ attempts: MAX_ATTEMPTS - 1 }), deps(store, pub))).toBe('failed')
    expect(store.calls).toEqual([`failed ["Falla temporal (se intentó ${MAX_ATTEMPTS} veces)"]`])
  })

  it('un problema del contenido falla sin reintentar', async () => {
    const store = fakeStore()
    const pub = publisher([{ kind: 'error', category: 'content', message: 'Formato inválido' }])
    expect(await processTarget(claimed(), deps(store, pub))).toBe('failed')
    expect(store.calls).toEqual(['failed ["Formato inválido"]'])
  })

  it('un problema de la cuenta la pausa', async () => {
    const store = fakeStore()
    const pub = publisher([{ kind: 'error', category: 'account', message: 'Token vencido' }])
    expect(await processTarget(claimed(), deps(store, pub))).toBe('paused')
    expect(store.calls).toEqual(['pause ["Token vencido"]'])
  })

  it('si no pasa la validación, falla sin llamar a la red', async () => {
    const store = fakeStore()
    const pub = publisher([], () => [
      { severity: 'warning', code: 'ratio', message: 'aviso' },
      { severity: 'error', code: 'image_format', message: 'Instagram solo acepta imágenes JPG.' },
    ])
    expect(await processTarget(claimed(), deps(store, pub))).toBe('failed')
    expect(pub.publish).not.toHaveBeenCalled()
    expect(store.calls).toEqual(['failed ["Instagram solo acepta imágenes JPG."]'])
  })

  it('si la cuenta no tiene token, se pausa; si un archivo no está listo, falla', async () => {
    const s1 = fakeStore()
    await processTarget(claimed(), deps(s1, publisher([]), async () => { throw new LoadError('account', 'Sin token') }))
    expect(s1.calls).toEqual(['pause ["Sin token"]'])
    const s2 = fakeStore()
    await processTarget(claimed(), deps(s2, publisher([]), async () => { throw new LoadError('content', 'Archivo no listo') }))
    expect(s2.calls).toEqual(['failed ["Archivo no listo"]'])
  })

  it('si perdió el lease (otro worker lo tomó), se detiene', async () => {
    const store = fakeStore(false)
    const pub = publisher([
      { kind: 'pending', checkpoint: { step: 'a' }, retryInSec: 0 },
      { kind: 'done', externalId: 'X', permalink: null },
    ])
    expect(await processTarget(claimed(), deps(store, pub))).toBe('lost')
    expect(pub.publish).toHaveBeenCalledTimes(1)
  })
})
