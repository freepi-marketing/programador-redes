export type Network = 'instagram' | 'facebook' | 'tiktok' | 'youtube'
export type Format = 'post' | 'carousel' | 'reel' | 'story' | 'video' | 'short' | 'photo_carousel'
export type ErrorCategory = 'transient' | 'account' | 'content'
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
export type Checkpoint = { [key: string]: Json }

/** Datos del archivo que se publica (publish_path), sin URL: basta para validar. */
export interface MediaMeta {
  kind: 'image' | 'video'
  mime: string
  width: number
  height: number
  durationSec: number | null
  sizeBytes: number
  videoCodec: string | null
}

/** Con URL firmada de lectura (24 h) para que la red descargue el archivo. */
export interface MediaInput extends MediaMeta {
  url: string
}

export interface TargetDraft {
  format: Format
  caption: string
  options: Record<string, unknown>
  media: MediaMeta[]
}

export interface TargetInput extends Omit<TargetDraft, 'media'> {
  media: MediaInput[]
}

export interface PublishContext {
  accessToken: string
  /** Id de la cuenta en la red (página de Facebook o usuario de Instagram). */
  accountId: string
  meta: Record<string, unknown>
}

export interface Issue {
  severity: 'error' | 'warning'
  code: string
  message: string
}

export type PublishResult =
  | { kind: 'done'; externalId: string; permalink: string | null }
  | { kind: 'pending'; checkpoint: Checkpoint; retryInSec: number }
  | { kind: 'error'; category: ErrorCategory; message: string; retryInSec?: number; restart?: boolean; raw?: unknown }

/**
 * Cada `publish` hace un paso y devuelve: listo, pendiente (con checkpoint para reanudar; retryInSec 0 = siguiente paso ya)
 * o error. Nunca lanza excepciones.
 */
export interface Publisher {
  network: Network
  formats: readonly Format[]
  validate(target: TargetDraft): Issue[]
  publish(target: TargetInput, ctx: PublishContext, checkpoint: Checkpoint | null): Promise<PublishResult>
}
