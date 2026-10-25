import { describe, expect, it } from 'vitest'
import { dbErrorMessage } from './errors'

describe('dbErrorMessage', () => {
  it('traduce los errores de las RPCs', () => {
    expect(dbErrorMessage({ message: 'post_not_editable' })).toBe('La publicación ya está saliendo o salió; no se puede editar.')
    expect(dbErrorMessage({ message: 'scheduled_at_in_past' })).toBe('La fecha y hora ya pasaron.')
    expect(dbErrorMessage({ message: 'media_not_ready' })).toBe('Algún archivo todavía se está procesando.')
    expect(dbErrorMessage({ message: 'account_not_active' })).toBe('Alguna cuenta necesita reconectarse.')
  })
  it('un error desconocido da un mensaje genérico', () => {
    expect(dbErrorMessage({ message: 'algo raro' })).toBe('No se pudo completar la acción.')
    expect(dbErrorMessage(null)).toBe('No se pudo completar la acción.')
  })
})
