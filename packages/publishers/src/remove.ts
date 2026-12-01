import { createLinkedInClient, LinkedInError } from './linkedin/api'
import { classifyMetaError } from './meta/errors'
import { GraphError, type GraphClient } from './meta/graph'
import type { PublishContext } from './types'

export type RemoveResult = { kind: 'removed' } | { kind: 'error'; transient: boolean; message: string }

/** Borra una publicación ya hecha. Nunca lanza excepciones. "Ya no existe" cuenta como eliminada. */
export interface Remover {
  remove(externalId: string, ctx: PublishContext): Promise<RemoveResult>
}

const NAME = { facebook: 'Facebook', instagram: 'Instagram' } as const

/** Graph responde 100/33 (o 404) cuando el objeto ya no existe. */
const isGone = (err: unknown) => err instanceof GraphError && (err.status === 404 || (err.code === 100 && err.subcode === 33))

export function createMetaRemover(graph: GraphClient, network: 'facebook' | 'instagram'): Remover {
  return {
    async remove(externalId, ctx) {
      try {
        await graph.delete(externalId, { access_token: ctx.accessToken })
        return { kind: 'removed' }
      } catch (err) {
        if (isGone(err)) return { kind: 'removed' }
        const c = classifyMetaError(err)
        return { kind: 'error', transient: c.category === 'transient', message: `No se pudo eliminar de ${NAME[network]}: ${c.message}` }
      }
    },
  }
}

type LinkedInDeleter = { deletePost(urn: string): Promise<void> }

export function createLinkedInRemover(client: (token: string) => LinkedInDeleter): Remover {
  return {
    async remove(externalId, ctx) {
      try {
        await client(ctx.accessToken).deletePost(externalId)
        return { kind: 'removed' }
      } catch (err) {
        if (err instanceof LinkedInError) {
          if (err.status === 404 || err.status === 410) return { kind: 'removed' }
          if (err.status === 401 || err.status === 403) {
            return { kind: 'error', transient: false, message: 'LinkedIn rechazó el acceso; hay que reconectar el perfil.' }
          }
          if (err.status !== null && err.status < 500 && err.status !== 429) {
            return { kind: 'error', transient: false, message: `No se pudo eliminar de LinkedIn: ${err.message}` }
          }
        }
        return { kind: 'error', transient: true, message: `No se pudo eliminar de LinkedIn: ${(err as Error).message}` }
      }
    },
  }
}

/** Atajo para el worker. */
export const linkedInDeleter = (version?: string) => (token: string) => createLinkedInClient(token, { version })
