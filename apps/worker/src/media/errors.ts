const NO_VIDEO = 'El archivo no tiene imagen ni video.'
const GENERIC = 'No se pudo leer el archivo.'

/** Texto seguro para guardar en probe_error y para logs: los errores de execFile traen la URL firmada en message/cmd. */
export function describeProbeError(err: unknown): string {
  if (err instanceof Error && err.message === NO_VIDEO) return NO_VIDEO
  const raw = (err as { stderr?: unknown } | null)?.stderr
  const stderr = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : ''
  const clean = stderr.replace(/https?:\/\/\S+/g, '[url]').trim().slice(0, 300).trim()
  return clean ? `No se pudo leer el archivo: ${clean}` : GENERIC
}
