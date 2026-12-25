import { validateDraft, type Format, type Issue, type MediaMeta, type Network, type StoryAssist } from '@programador/publishers/rules'

export interface EditorMediaMeta extends MediaMeta {
  id: string
  ready: boolean
  /** El original se borró de R2 tras publicarse; solo queda la miniatura. */
  purged?: boolean
}

export interface EditorTarget {
  accountId: string
  network: Network
  format: Format
  captionOverride: string
}

/** El texto propio de un destino; si está vacío o solo tiene espacios, el destino usa el texto base (''). */
export function normalizeOverride(override: string): string {
  return override.trim() ? override : ''
}

/** Avisos por destino (accountId → issues), con las mismas reglas que aplica el worker al publicar. */
export function validatePost(input: { caption: string; media: EditorMediaMeta[]; targets: EditorTarget[]; storyAssist?: StoryAssist | null }): Record<string, Issue[]> {
  const purged = input.media.some((m) => m.purged)
  const notReady = input.media.some((m) => !m.ready && !m.purged)
  const options = input.storyAssist?.enabled ? { storyAssist: input.storyAssist } : {}
  return Object.fromEntries(
    input.targets.map((t) => {
      const issues = validateDraft(t.network, {
        format: t.format,
        caption: normalizeOverride(t.captionOverride) || input.caption,
        options,
        media: input.media.filter((m) => m.ready),
      })
      if (notReady) issues.unshift({ severity: 'error', code: 'media_not_ready', message: 'Algún archivo todavía se está procesando.' })
      if (purged) issues.unshift({ severity: 'error', code: 'media_purged', message: 'Un archivo se archivó tras publicarse; quítalo y vuelve a subirlo.' })
      return [t.accountId, issues]
    }),
  )
}
