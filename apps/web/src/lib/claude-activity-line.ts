const DONE: Record<string, string> = {
  create_draft: 'Creó un borrador',
  update_draft: 'Editó un borrador',
  move_draft: 'Movió un borrador',
  import_media_from_url: 'Trajo un archivo desde un enlace',
  prepare_schedule: 'Preparó programar',
  prepare_publish_now: 'Preparó publicar ya',
  prepare_reschedule: 'Preparó cambiar fecha',
  prepare_unschedule: 'Preparó desprogramar',
  prepare_approve: 'Preparó aprobar',
  mark_comments_read: 'Marcó comentarios como leídos',
  prepare_reply: 'Preparó responder un comentario',
  trash_draft: 'Mandó un borrador a la papelera',
  restore_from_trash: 'Restauró de la papelera',
  prepare_trash: 'Preparó mandar a la papelera',
  prepare_remove_from_network: 'Preparó eliminar de redes',
  confirm: 'Confirmó una acción',
}
const TRIED: Record<string, string> = {
  create_draft: 'Crear un borrador',
  update_draft: 'Editar un borrador',
  move_draft: 'Mover un borrador',
  import_media_from_url: 'Traer un archivo',
  prepare_schedule: 'Preparar programar',
  prepare_publish_now: 'Preparar publicar ya',
  prepare_reschedule: 'Preparar cambiar fecha',
  prepare_unschedule: 'Preparar desprogramar',
  prepare_approve: 'Preparar aprobar',
  mark_comments_read: 'Marcar comentarios como leídos',
  prepare_reply: 'Preparar responder un comentario',
  trash_draft: 'Mandar un borrador a la papelera',
  restore_from_trash: 'Restaurar de la papelera',
  prepare_trash: 'Preparar mandar a la papelera',
  prepare_remove_from_network: 'Preparar eliminar de redes',
  confirm: 'Confirmar una acción',
}

export function activityLine(a: { tool: string; result: string; brand: string | null; error: string | null }): string {
  const brand = a.brand ? ` · ${a.brand}` : ''
  if (a.result === 'ok') return `${DONE[a.tool] ?? a.tool}${brand}`
  if (a.result === 'rejected') return `${TRIED[a.tool] ?? a.tool}${brand} (rechazado${a.error ? `: ${a.error}` : ''})`
  return `${TRIED[a.tool] ?? a.tool}${brand} (error)`
}
