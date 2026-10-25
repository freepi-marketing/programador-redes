export const NO_VIDEO = 'El archivo no tiene imagen ni video.'
export const KIND_MISMATCH = 'El archivo no coincide con su tipo (imagen o video).'
export const MIME_MISMATCH = 'El archivo no coincide con su formato (por ejemplo, un PNG con extensión JPG).'
const GENERIC = 'No se pudo leer el archivo.'
const UNREADABLE = [/Invalid data found when processing input/i, /moov atom not found/i, /could not find codec parameters/i]

/** Error definitivo del contenido: reintentar no lo arregla. */
export class ContentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ContentError'
  }
}

function stderrOf(err: unknown): string {
  const raw = (err as { stderr?: unknown } | null)?.stderr
  return typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : ''
}

export function isContentError(err: unknown): boolean {
  if (err instanceof ContentError) return true
  const stderr = stderrOf(err)
  return UNREADABLE.some((re) => re.test(stderr))
}

/** Texto seguro para guardar en probe_error y para logs: los errores de execFile traen la URL firmada en message/cmd. */
export function describeProbeError(err: unknown): string {
  if (err instanceof ContentError) return err.message
  const clean = stderrOf(err).replace(/https?:\/\/\S+/g, '[url]').trim().slice(0, 300).trim()
  return clean ? `No se pudo leer el archivo: ${clean}` : GENERIC
}
