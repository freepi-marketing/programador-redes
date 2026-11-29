const MESSAGES: Record<string, string> = {
  post_not_editable: 'La publicación ya está saliendo o salió; no se puede editar.',
  post_not_found: 'La publicación ya no existe.',
  scheduled_at_in_past: 'La fecha y hora ya pasaron.',
  post_without_targets: 'Elige al menos una cuenta.',
  target_without_media: 'Falta elegir archivos para alguna red.',
  media_not_ready: 'Algún archivo todavía se está procesando.',
  media_purged: 'Un archivo se archivó tras publicarse; vuelve a subirlo.',
  account_not_active: 'Alguna cuenta necesita reconectarse.',
  post_publishing: 'Se está publicando en este momento; espera un minuto.',
  post_committed: 'Ya pasó el punto sin retorno; no se puede desprogramar.',
  target_committed: 'Ya pasó el punto sin retorno; usa "Revisar" en lugar de reintentar.',
  target_not_retryable: 'Solo se pueden reintentar destinos fallidos o vencidos.',
  nothing_to_approve: 'No hay nada por aprobar.',
  target_not_in_review: 'Este destino ya no está en revisión.',
  not_a_draft: 'Solo se pueden cambiar borradores. Esta publicación ya está programada o publicada.',
  invalid_timezone: 'La zona horaria no es válida.',
  not_team_member: 'Tu usuario no pertenece al equipo.',
  invalid_email: 'Ese correo no es válido.',
  cannot_remove_self: 'No puedes quitarte acceso a ti.',
  oauth_client_required: 'Esto solo se puede hacer desde la conexión de Claude.',
  confirmation_not_found: 'Esa confirmación no existe o no es tuya. Vuelve a prepararla.',
  confirmation_used: 'Esa confirmación ya se usó. Revisa la publicación con get_post.',
  confirmation_expired: 'Pasaron más de 10 minutos desde que se preparó; vuelve a prepararla.',
  confirmation_stale: 'La publicación cambió desde que se preparó; vuelve a prepararla.',
  comment_not_found: 'El comentario ya no existe.',
  comment_is_own: 'Es una respuesta de la marca; no se responde.',
  comment_answered: 'Ya se respondió este comentario. Si hay que responder otra vez, hazlo desde la Bandeja.',
  reply_empty: 'Escribe la respuesta.',
  reply_too_long: 'La respuesta es demasiado larga.',
}

export function dbErrorMessage(error: { message?: string } | null | undefined): string {
  const text = error?.message ?? ''
  const key = Object.keys(MESSAGES).find((k) => text.includes(k))
  return key ? MESSAGES[key] : 'No se pudo completar la acción.'
}
