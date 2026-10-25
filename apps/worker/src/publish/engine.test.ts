import { describe, expect, it, vi } from 'vitest'
import type { Publisher, PublishResult } from '@programador/publishers'
import { LoadError, MAX_ATTEMPTS, MAX_INLINE_STEPS, processTarget, type Claimed, type Loaded, type Store } from './engine'

const claimed = (over: Partial<Claimed> = {}): Claimed => ({
  id: 'T1', lease_token: 'L1', attempts: 0, checkpoint: null, committed_at: null, social_account_id: 'A1', ...over,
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
    markCommitting: rec('committing'),
    markNeedsReview: rec('review'),
    uncommit: rec('uncommit'),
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

  describe('punto sin retorno', () => {
    const committing = { step: 'committing', action: 'feed-text' }
    const COMMITTED = '2026-10-24T10:00:00Z'

    it('al comprometer guarda el checkpoint, marca committed_at y llama de inmediato con fresh', async () => {
      const store = fakeStore()
      const pub = publisher([
        { kind: 'pending', checkpoint: committing, retryInSec: 0, commit: true },
        { kind: 'done', externalId: 'P1', permalink: 'p' },
      ])
      expect(await processTarget(claimed(), deps(store, pub))).toBe('published')
      expect(store.calls).toEqual([
        'committing [{"step":"committing","action":"feed-text"}]',
        'extend []',
        'published ["P1","p"]',
      ])
      expect(pub.publish).toHaveBeenLastCalledWith(loaded.input, loaded.ctx, { ...committing, fresh: true })
    })

    it('si pierde el lease al comprometer, no llama a publicar', async () => {
      const store = fakeStore(false)
      const pub = publisher([{ kind: 'pending', checkpoint: committing, retryInSec: 0, commit: true }])
      expect(await processTarget(claimed(), deps(store, pub))).toBe('lost')
      expect(pub.publish).toHaveBeenCalledTimes(1)
    })

    it('aunque se acaben los pasos justo al comprometer, hace la llamada con fresh', async () => {
      const store = fakeStore()
      const steps: PublishResult[] = Array.from({ length: MAX_INLINE_STEPS - 1 }, (_, i) => ({
        kind: 'pending' as const, checkpoint: { step: 'upload', n: i }, retryInSec: 0,
      }))
      const pub = publisher([
        ...steps,
        { kind: 'pending', checkpoint: committing, retryInSec: 0, commit: true },
        { kind: 'done', externalId: 'P1', permalink: null },
      ])
      expect(await processTarget(claimed(), deps(store, pub))).toBe('published')
      expect(pub.publish).toHaveBeenCalledTimes(MAX_INLINE_STEPS + 1)
      expect(pub.publish).toHaveBeenLastCalledWith(loaded.input, loaded.ctx, { ...committing, fresh: true })
      expect(store.calls.at(-1)).toBe('published ["P1",null]')
    })

    it('un error uncertain deja el destino en revisión', async () => {
      const store = fakeStore()
      const pub = publisher([
        { kind: 'pending', checkpoint: committing, retryInSec: 0, commit: true },
        { kind: 'error', category: 'uncertain', message: 'No sabemos si salió' },
      ])
      expect(await processTarget(claimed(), deps(store, pub))).toBe('review')
      expect(store.calls.at(-1)).toBe('review ["No sabemos si salió"]')
    })

    it('comprometido: un error de contenido va a revisión, no a fallido', async () => {
      const store = fakeStore()
      const pub = publisher([{ kind: 'error', category: 'content', message: 'Rechazado' }])
      expect(await processTarget(claimed({ committed_at: COMMITTED, checkpoint: committing }), deps(store, pub))).toBe('review')
      expect(store.calls).toEqual(['review ["Después de publicar: Rechazado"]'])
    })

    it('comprometido: un error de cuenta va a revisión, sin pausar', async () => {
      const store = fakeStore()
      const pub = publisher([{ kind: 'error', category: 'account', message: 'Token vencido' }])
      expect(await processTarget(claimed({ committed_at: COMMITTED }), deps(store, pub))).toBe('review')
      expect(store.calls).toEqual(['review ["Después de publicar: Token vencido"]'])
    })

    it('comprometido: un error que pide empezar de nuevo va a revisión', async () => {
      const store = fakeStore()
      const pub = publisher([{ kind: 'error', category: 'transient', message: 'Venció', restart: true }])
      expect(await processTarget(claimed({ committed_at: COMMITTED, checkpoint: { step: 'x' } }), deps(store, pub))).toBe('review')
      expect(store.calls).toEqual(['review ["Después de publicar: Venció"]'])
    })

    it('comprometido en esta misma corrida: un error de contenido también va a revisión', async () => {
      const store = fakeStore()
      const pub = publisher([
        { kind: 'pending', checkpoint: committing, retryInSec: 0, commit: true },
        { kind: 'error', category: 'content', message: 'Rechazado' },
      ])
      expect(await processTarget(claimed(), deps(store, pub))).toBe('review')
      expect(store.calls.at(-1)).toBe('review ["Después de publicar: Rechazado"]')
    })

    it('comprometido: un error temporal se reintenta conservando el checkpoint', async () => {
      const store = fakeStore()
      const pub = publisher([{ kind: 'error', category: 'transient', message: 'Falla temporal' }])
      const cp = { step: 'processing', videoId: 'V1' }
      expect(await processTarget(claimed({ committed_at: COMMITTED, checkpoint: cp, attempts: 1 }), deps(store, pub))).toBe('retry')
      expect(store.calls).toEqual(['retry [2,300,{"step":"processing","videoId":"V1"},"Falla temporal"]'])
    })

    it('comprometido: al agotar los intentos va a revisión', async () => {
      const store = fakeStore()
      const pub = publisher([{ kind: 'error', category: 'transient', message: 'Falla temporal' }])
      expect(await processTarget(claimed({ committed_at: COMMITTED, attempts: MAX_ATTEMPTS - 1 }), deps(store, pub))).toBe('review')
      expect(store.calls).toEqual([`review ["Después de publicar: Falla temporal (se intentó ${MAX_ATTEMPTS} veces)"]`])
    })

    it('comprometido: no vuelve a validar el contenido', async () => {
      const store = fakeStore()
      const pub = publisher([{ kind: 'done', externalId: 'P1', permalink: null }], () => [
        { severity: 'error', code: 'x', message: 'Ya no pasa la validación' },
      ])
      expect(await processTarget(claimed({ committed_at: COMMITTED, checkpoint: { step: 'processing' } }), deps(store, pub))).toBe('published')
      expect(store.calls).toEqual(['published ["P1",null]'])
    })

    it('Instagram: media_publish ambiguo en el último intento queda comprometido y va a revisión, nunca a fallido', async () => {
      const store = fakeStore()
      const igCommit = { step: 'committing', containerId: 'C1', startedAt: COMMITTED }
      const pub = publisher([
        { kind: 'pending', checkpoint: igCommit, retryInSec: 0, commit: true },
        { kind: 'error', category: 'transient', message: 'Meta no respondió a tiempo.' },
      ])
      const t = claimed({ attempts: MAX_ATTEMPTS - 1, checkpoint: { step: 'container', containerId: 'C1', polls: 0 } })
      expect(await processTarget(t, deps(store, pub))).toBe('review')
      expect(store.calls).toEqual([
        `committing [${JSON.stringify(igCommit)}]`,
        'extend []',
        `review ["Después de publicar: Meta no respondió a tiempo. (se intentó ${MAX_ATTEMPTS} veces)"]`,
      ])
    })

    it('Instagram: media_publish ambiguo con intentos de sobra se reintenta conservando committing', async () => {
      const store = fakeStore()
      const igCommit = { step: 'committing', containerId: 'C1' }
      const pub = publisher([
        { kind: 'pending', checkpoint: igCommit, retryInSec: 0, commit: true },
        { kind: 'error', category: 'transient', message: 'Meta no respondió a tiempo.' },
      ])
      expect(await processTarget(claimed({ attempts: 1 }), deps(store, pub))).toBe('retry')
      expect(store.calls.at(-1)).toBe(`retry [2,300,${JSON.stringify(igCommit)},"Meta no respondió a tiempo."]`)
    })

    describe('Meta rechazó sin publicar (notApplied)', () => {
      const ready = { step: 'ready', action: 'feed-text' }
      const rejected = (category: 'transient' | 'content' | 'account', extra: Partial<PublishResult> = {}): PublishResult[] => [
        { kind: 'pending', checkpoint: committing, retryInSec: 0, commit: true },
        { kind: 'error', category, message: 'Rechazado', notApplied: true, revertTo: ready, ...extra } as PublishResult,
      ]

      it('temporal: deshace el compromiso y reintenta desde revertTo', async () => {
        const store = fakeStore()
        expect(await processTarget(claimed({ attempts: 1 }), deps(store, publisher(rejected('transient', { retryInSec: 900 }))))).toBe('retry')
        expect(store.calls.slice(2)).toEqual([`uncommit [${JSON.stringify(ready)}]`, `retry [2,900,${JSON.stringify(ready)},"Rechazado"]`])
      })

      it('temporal en el último intento: ya no está comprometido, así que falla', async () => {
        const store = fakeStore()
        expect(await processTarget(claimed({ attempts: MAX_ATTEMPTS - 1 }), deps(store, publisher(rejected('transient'))))).toBe('failed')
        expect(store.calls.slice(2)).toEqual([`uncommit [${JSON.stringify(ready)}]`, `failed ["Rechazado (se intentó ${MAX_ATTEMPTS} veces)"]`])
      })

      it('contenido: deshace el compromiso y falla', async () => {
        const store = fakeStore()
        expect(await processTarget(claimed(), deps(store, publisher(rejected('content'))))).toBe('failed')
        expect(store.calls.slice(2)).toEqual([`uncommit [${JSON.stringify(ready)}]`, 'failed ["Rechazado"]'])
      })

      it('cuenta: deshace el compromiso y pausa', async () => {
        const store = fakeStore()
        expect(await processTarget(claimed(), deps(store, publisher(rejected('account'))))).toBe('paused')
        expect(store.calls.slice(2)).toEqual([`uncommit [${JSON.stringify(ready)}]`, 'pause ["Rechazado"]'])
      })

      it('desde un destino ya comprometido al reclamarlo también deshace el compromiso', async () => {
        const store = fakeStore()
        const pub = publisher([{ kind: 'error', category: 'content', message: 'Rechazado', notApplied: true, revertTo: ready }])
        expect(await processTarget(claimed({ committed_at: COMMITTED, checkpoint: committing }), deps(store, pub))).toBe('failed')
        expect(store.calls).toEqual([`uncommit [${JSON.stringify(ready)}]`, 'failed ["Rechazado"]'])
      })

      it('si pierde el lease al deshacer, se detiene', async () => {
        const store = fakeStore()
        store.uncommit = vi.fn(async () => false)
        expect(await processTarget(claimed(), deps(store, publisher(rejected('content'))))).toBe('lost')
        expect(store.markFailed).not.toHaveBeenCalled()
      })
    })

    it('comprometido: si no se puede cargar el contexto, va a revisión', async () => {
      const s1 = fakeStore()
      await processTarget(claimed({ committed_at: COMMITTED }), deps(s1, publisher([]), async () => { throw new LoadError('account', 'Sin token') }))
      expect(s1.calls).toEqual(['review ["Después de publicar: Sin token"]'])
      const s2 = fakeStore()
      await processTarget(claimed({ committed_at: COMMITTED }), deps(s2, publisher([]), async () => { throw new LoadError('content', 'Archivo no listo') }))
      expect(s2.calls).toEqual(['review ["Después de publicar: Archivo no listo"]'])
    })
  })
})
