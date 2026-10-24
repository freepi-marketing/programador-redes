export const MAX_UPLOAD_BYTES = 1024 ** 3

const KIND_BY_MIME = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'video/mp4': 'video',
  'video/quicktime': 'video',
} as const

export type MediaKind = (typeof KIND_BY_MIME)[keyof typeof KIND_BY_MIME]

export function validateUploadRequest(
  mime: string,
  size: number,
): { ok: true; kind: MediaKind } | { ok: false; error: string } {
  const kind = KIND_BY_MIME[mime as keyof typeof KIND_BY_MIME]
  if (!kind) return { ok: false, error: 'Formato no soportado. Usa JPG, PNG, MP4 o MOV.' }
  if (size <= 0) return { ok: false, error: 'El archivo está vacío.' }
  if (size > MAX_UPLOAD_BYTES) return { ok: false, error: 'El archivo pesa más de 1 GB.' }
  return { ok: true, kind }
}

export function safeFileName(name: string): string {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : ''
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const suffix = ext ? `.${ext}` : ''
  return `${(base || 'archivo').slice(0, 100 - suffix.length)}${suffix}`
}
