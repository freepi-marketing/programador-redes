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
    ['comment_not_found', 'El comentario ya no existe.'],
    ['comment_is_own', 'Es una respuesta de la marca; no se responde.'],
    ['comment_answered', 'Ya se respondió este comentario. Si hay que responder otra vez, hazlo desde la Bandeja.'],
    ['reply_empty', 'Escribe la respuesta.'],
    ['reply_too_long', 'La respuesta es demasiado larga.'],
    ['post_in_trash', 'La publicación está en la papelera; restáurala para cambiarla.'],
    ['post_in_progress', 'Se está publicando o eliminando en este momento; espera un minuto.'],
    ['post_has_published', 'Ya salió en alguna red: elimínala primero de las redes donde salió.'],
    ['post_scheduled', 'Está programada o por aprobar: confírmalo antes de mandarla a la papelera.'],
    ['post_not_in_trash', 'La publicación no está en la papelera.'],
    ['post_all_removed', 'Ya se eliminó de todas sus redes; no hay qué restaurar.'],
    ['target_not_published', 'Solo se puede eliminar lo que ya está publicado.'],
    ['target_not_found', 'Esa red ya no está en la publicación.'],
    ['invalid_items', 'Elige de 1 a 20 publicaciones.'],
  ])('%s', (code, text) => {
    expect(dbErrorMessage({ message: code })).toBe(text)
  })
})
