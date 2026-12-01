import { describe, expect, it } from 'vitest'
import { formatRemoveConfirmation, formatTrash, formatTrashConfirmation, pickRemovalTargets, removalMode, trashProblem } from './trash'
import type { TargetInfo } from './read'

const t = (over: Partial<TargetInfo> = {}): TargetInfo => ({ id: 't1', network: 'facebook', account: 'Freepi', status: 'published', externalId: 'x1', permalink: 'https://fb.com/x', ...over })

describe('removalMode', () => {
  it('Facebook, LinkedIn e Instagram por página con id van por API; lo demás es manual', () => {
    expect(removalMode('facebook', 'x')).toBe('api')
    expect(removalMode('linkedin', 'urn')).toBe('api')
    expect(removalMode('facebook', null)).toBe('manual')
    expect(removalMode('instagram', 'x')).toBe('api')
    expect(removalMode('instagram', 'x', 'instagram')).toBe('manual')
    expect(removalMode('tiktok', 'x')).toBe('manual')
  })
})

describe('trashProblem', () => {
  const s = (status: TargetInfo['status'], committed_at: string | null = null) => ({ status, committed_at })
  it('publicado o en curso no va a la papelera', () => {
    expect(trashProblem([s('published'), s('draft')], false)).toContain('elimínala primero')
    expect(trashProblem([s('publishing')], false)).toContain('en este momento')
    expect(trashProblem([s('draft', '2026-01-01')], false)).toContain('en este momento')
  })
  it('trash_draft no toca lo programado', () => {
    expect(trashProblem([s('scheduled')], true)).toBe('Está programada o por aprobar: usa prepare_trash.')
    expect(trashProblem([s('scheduled')], false)).toBeNull()
    expect(trashProblem([s('draft'), s('removed', '2026-01-01')], true)).toBeNull()
  })
})

describe('pickRemovalTargets', () => {
  const info = [t(), t({ id: 't2', network: 'tiktok' }), t({ id: 't3', network: 'instagram', status: 'draft' })]
  it('sin redes elige todo lo publicado', () => {
    expect(pickRemovalTargets(info)).toEqual({ targets: [info[0], info[1]] })
  })
  it('con redes, solo esas', () => {
    expect(pickRemovalTargets(info, ['tiktok'])).toEqual({ targets: [info[1]] })
  })
  it('una red que no está publicada', () => {
    expect(pickRemovalTargets(info, ['instagram'])).toEqual({ problem: 'No está publicada en Instagram.' })
    expect(pickRemovalTargets([t({ status: 'draft' })])).toEqual({ problem: 'No está publicada en ninguna red.' })
  })
})

describe('resúmenes', () => {
  it('papelera: lista, avisa de lo programado y pide el sí', () => {
    const out = formatTrashConfirmation('conf-1', [
      { id: 'p1', brand: 'Freepi', timezone: 'America/Mexico_City', caption: 'Promo', title: null, scheduledAt: '2026-12-05T18:00:00Z', scheduled: true },
      { id: 'p2', brand: 'Freeby', timezone: 'America/Mexico_City', caption: '', title: 'Pieza Notion', scheduledAt: null, scheduled: false },
    ])
    expect(out).toContain('Mandar a la papelera 2 publicaciones')
    expect(out).toContain('- Freepi · 2026-12-05 12:00 (America/Mexico_City) · programada · "Promo"')
    expect(out).toContain('- Freeby · sin fecha · Pieza Notion')
    expect(out).toContain('deja de estar programado')
    expect(out).toContain('30 días')
    expect(out).toContain('confirmation_id conf-1')
  })

  it('eliminar: API y manual dicen cosas distintas', () => {
    const out = formatRemoveConfirmation('conf-2', { brand: 'Freepi', caption: 'Hola', title: null }, [t(), t({ id: 't2', network: 'tiktok', account: '@freepiio', permalink: 'https://tiktok.com/v' })])
    expect(out).toContain('- Facebook Freepi: el Planner la borra de la red. No se puede deshacer.')
    expect(out).toContain('- TikTok @freepiio: bórrala tú en la app (https://tiktok.com/v) y confirma solo cuando ya no esté')
    expect(out).toContain('confirmation_id conf-2')
  })

  it('lista de la papelera', () => {
    expect(formatTrash([])).toBe('La papelera está vacía.')
    const out = formatTrash([{ postId: 'p1', brand: 'Freepi', caption: 'Hola\nmundo', title: null, deletedAt: '2026-12-01T18:00:00Z', networks: [{ network: 'tiktok', status: 'removed' }] }])
    expect(out).toContain('- Freepi · "Hola / mundo" · TikTok (eliminada de la red) · se borra el 2026-12-31 · id p1')
  })
})
