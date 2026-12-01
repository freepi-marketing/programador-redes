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

  it('nombra las acciones con confirmación', () => {
    expect(activityLine({ tool: 'prepare_schedule', result: 'ok', brand: 'Freepi', error: null })).toBe('Preparó programar · Freepi')
    expect(activityLine({ tool: 'prepare_reply', result: 'ok', brand: 'Freepi', error: null })).toBe('Preparó responder un comentario · Freepi')
    expect(activityLine({ tool: 'prepare_trash', result: 'ok', brand: 'Freepi', error: null })).toBe('Preparó mandar a la papelera · Freepi')
    expect(activityLine({ tool: 'prepare_remove_from_network', result: 'ok', brand: 'Freepi', error: null })).toBe('Preparó eliminar de redes · Freepi')
    expect(activityLine({ tool: 'trash_draft', result: 'ok', brand: 'Freepi', error: null })).toBe('Mandó un borrador a la papelera · Freepi')
    expect(activityLine({ tool: 'restore_from_trash', result: 'rejected', brand: null, error: 'x' })).toBe('Restaurar de la papelera (rechazado: x)')
    expect(activityLine({ tool: 'confirm', result: 'ok', brand: 'Freepi', error: null })).toBe('Confirmó una acción · Freepi')
    expect(activityLine({ tool: 'confirm', result: 'rejected', brand: null, error: 'Esa confirmación ya se usó.' })).toBe('Confirmar una acción (rechazado: Esa confirmación ya se usó.)')
  })
})
