const DONE: Record<string, string> = {
  create_draft: 'Creó un borrador',
  update_draft: 'Editó un borrador',
  move_draft: 'Movió un borrador',
  import_media_from_url: 'Trajo un archivo desde un enlace',
}
const TRIED: Record<string, string> = {
  create_draft: 'Crear un borrador',
  update_draft: 'Editar un borrador',
  move_draft: 'Mover un borrador',
  import_media_from_url: 'Traer un archivo',
}

export function activityLine(a: { tool: string; result: string; brand: string | null; error: string | null }): string {
  const brand = a.brand ? ` · ${a.brand}` : ''
  if (a.result === 'ok') return `${DONE[a.tool] ?? a.tool}${brand}`
  if (a.result === 'rejected') return `${TRIED[a.tool] ?? a.tool}${brand} (rechazado${a.error ? `: ${a.error}` : ''})`
  return `${TRIED[a.tool] ?? a.tool}${brand} (error)`
}
