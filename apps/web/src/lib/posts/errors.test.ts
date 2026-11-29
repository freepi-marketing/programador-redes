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

describe('dbErrorMessage de confirmaciones', () => {
  it.each([
    ['oauth_client_required', 'Esto solo se puede hacer desde la conexión de Claude.'],
    ['confirmation_not_found', 'Esa confirmación no existe o no es tuya. Vuelve a prepararla.'],
    ['confirmation_used', 'Esa confirmación ya se usó. Revisa la publicación con get_post.'],
    ['confirmation_expired', 'Pasaron más de 10 minutos desde que se preparó; vuelve a prepararla.'],
    ['confirmation_stale', 'La publicación cambió desde que se preparó; vuelve a prepararla.'],
  ])('%s', (code, text) => {
    expect(dbErrorMessage({ message: code })).toBe(text)
  })
})
