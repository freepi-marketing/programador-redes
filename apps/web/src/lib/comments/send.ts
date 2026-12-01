import 'server-only'
import { createReplySender, type ReplySender } from '@programador/comments'
import { instagramClient } from '@/lib/instagram'
import { metaClient } from '@/lib/meta'

/** Clientes nuevos por envío: las variables se leen en el servidor al momento. */
export const sendReply: ReplySender = (input) => createReplySender({ graph: metaClient(), instagramGraph: instagramClient() })(input)
