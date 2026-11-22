import { describe, expect, it } from 'vitest'
import { activityLine } from './claude-activity-line'

describe('activityLine', () => {
  it('describe la acción en una línea', () => {
    expect(activityLine({ tool: 'create_draft', result: 'ok', brand: 'Freeby', error: null })).toBe('Creó un borrador · Freeby')
    expect(activityLine({ tool: 'update_draft', result: 'rejected', brand: null, error: 'Solo se pueden cambiar borradores.' })).toBe('Editar un borrador (rechazado: Solo se pueden cambiar borradores.)')
    expect(activityLine({ tool: 'otra_cosa', result: 'error', brand: 'SEAL', error: 'x' })).toBe('otra_cosa · SEAL (error)')
  })

  it('tiene etiquetas para traer archivos desde un enlace', () => {
    expect(activityLine({ tool: 'import_media_from_url', result: 'ok', brand: 'Freeby', error: null })).toBe('Trajo un archivo desde un enlace · Freeby')
    expect(activityLine({ tool: 'import_media_from_url', result: 'rejected', brand: null, error: null })).toBe('Traer un archivo (rechazado)')
  })
})
