import { describe, expect, it } from 'vitest'
import { authorLabel, buildThreads, parseOriginFilter, parseStatusFilter, type InboxComment } from './threads'

const row = (id: string, extra: Partial<InboxComment> = {}): InboxComment => ({
  id, accountKey: 'instagram:ig', socialAccountId: 'a', externalCommentId: id, externalPostId: 'p1', parentExternalId: null,
  authorName: 'ana', text: id, commentedAt: '2026-10-20T10:00:00Z', isOwn: false, status: 'read', autoState: null, autoRuleId: null, autoRuleName: null, autoError: null, ...extra,
})

describe('parseStatusFilter', () => {
  it('Nuevos es el predeterminado', () => {
    expect(parseStatusFilter(undefined)).toBe('nuevos')
    expect(parseStatusFilter('raro')).toBe('nuevos')
    expect(parseStatusFilter('todos')).toBe('todos')
    expect(parseStatusFilter('respondidos')).toBe('respondidos')
  })
})

describe('authorLabel', () => {
  it('sin autor, dice de qué red', () => {
    expect(authorLabel('ana', 'facebook')).toBe('ana')
    expect(authorLabel(null, 'facebook')).toBe('Alguien en Facebook')
    expect(authorLabel('', 'instagram')).toBe('Alguien en Instagram')
    expect(authorLabel(null, 'tiktok')).toBe('Alguien en TikTok')
  })
})

describe('buildThreads', () => {
  it('pone las respuestas bajo el principal, de la más vieja a la más nueva', () => {
    const threads = buildThreads([
      row('r2', { parentExternalId: 'c1', commentedAt: '2026-10-20T12:00:00Z' }),
      row('c1'),
      row('r1', { parentExternalId: 'c1', commentedAt: '2026-10-20T11:00:00Z' }),
    ], 'todos')
    expect(threads).toHaveLength(1)
    expect(threads[0]!.root.id).toBe('c1')
    expect(threads[0]!.replies.map((r) => r.id)).toEqual(['r1', 'r2'])
  })

  it('una respuesta a otra respuesta queda en el mismo hilo', () => {
    const threads = buildThreads([row('c1'), row('r1', { parentExternalId: 'c1' }), row('r2', { parentExternalId: 'r1' })], 'todos')
    expect(threads[0]!.replies.map((r) => r.id).sort()).toEqual(['r1', 'r2'])
  })

  it('sin el principal guardado, la respuesta se muestra sola', () => {
    const threads = buildThreads([row('r1', { parentExternalId: 'perdido' })], 'todos')
    expect(threads[0]!.root.id).toBe('r1')
  })

  it('un ciclo raro no cuelga', () => {
    expect(buildThreads([row('a', { parentExternalId: 'b' }), row('b', { parentExternalId: 'a' })], 'todos').length).toBeGreaterThan(0)
  })

  it('el mismo id en otra cuenta es otro hilo', () => {
    expect(buildThreads([row('c1'), row('c1', { id: 'x', accountKey: 'facebook:fb' })], 'todos')).toHaveLength(2)
  })

  it('una cuenta en dos marcas no duplica el comentario', () => {
    const threads = buildThreads([row('c1', { id: 'uno', socialAccountId: 'a' }), row('c1', { id: 'dos', socialAccountId: 'b' })], 'todos')
    expect(threads).toHaveLength(1)
    expect(threads[0]!.replies).toEqual([])
  })

  it('los más recientes primero, por su actividad', () => {
    const threads = buildThreads([
      row('viejo', { commentedAt: '2026-10-01T10:00:00Z' }),
      row('respuesta', { parentExternalId: 'viejo', commentedAt: '2026-10-25T10:00:00Z' }),
      row('medio', { commentedAt: '2026-10-10T10:00:00Z' }),
    ], 'todos')
    expect(threads.map((t) => t.root.id)).toEqual(['viejo', 'medio'])
  })

  it('Nuevos: hilos con algo sin leer de otra persona', () => {
    const rows = [
      row('a', { status: 'new' }),
      row('b'),
      row('c'),
      row('c-r', { parentExternalId: 'c', status: 'new' }),
      row('d', { status: 'new', isOwn: true }),
    ]
    expect(buildThreads(rows, 'nuevos').map((t) => t.root.id).sort()).toEqual(['a', 'c'])
  })

  it('Respondidos: hilos con algo respondido', () => {
    const rows = [row('a', { status: 'answered' }), row('b', { status: 'new' })]
    expect(buildThreads(rows, 'respondidos').map((t) => t.root.id)).toEqual(['a'])
  })
})

describe('filtro de origen', () => {
  it('solo acepta los conocidos; por defecto, todo', () => {
    expect(parseOriginFilter('anuncios')).toBe('anuncios')
    expect(parseOriginFilter('organico')).toBe('organico')
    expect(parseOriginFilter(undefined)).toBe('todos')
    expect(parseOriginFilter('otro')).toBe('todos')
  })
})
