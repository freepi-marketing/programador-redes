import type { Db } from '@programador/db'

/** Latido: el vigilante de Supabase avisa si pasan 10 minutos sin él. */
export async function beat(db: Db): Promise<void> {
  const { error } = await db.rpc('worker_beat', {})
  if (error) throw error
}

/** Deja la llave del bot en el Vault para que el vigilante pueda avisar aunque el worker esté caído. */
export async function registerWatchdog(db: Db, token: string, chatId: string, log: Pick<Console, 'error'> = console): Promise<void> {
  const { error } = await db.rpc('set_watchdog_telegram', { p_token: token, p_chat_id: chatId })
  // Sin esto el worker sigue funcionando; solo no habría aviso de caída.
  if (error) log.error('[watchdog] no se pudo guardar la llave del bot en el Vault:', error.message)
}

const FAIL_AFTER_MS = 5 * 60_000
const MAX_DETAIL = 300

const describe = (err: unknown) => {
  const text = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err)
  const chars = [...text.replace(/\s+/g, ' ').trim()]
  return chars.length > MAX_DETAIL ? `${chars.slice(0, MAX_DETAIL - 1).join('')}…` : chars.join('')
}

/**
 * Para tareas que, si fallan, frenan lo programado: avisa una vez cuando llevan 5 minutos fallando sin parar
 * y otra cuando vuelven a funcionar. El error se sigue lanzando para que el ciclo lo registre.
 */
export function createFailureWatch({ send, now = Date.now, afterMs = FAIL_AFTER_MS }: {
  send: (text: string) => Promise<void>
  now?: () => number
  afterMs?: number
}) {
  // El aviso nunca debe detener la tarea.
  const notify = (text: string) => void send(text).catch(() => undefined)
  return (label: string, run: () => Promise<void>): (() => Promise<void>) => {
    let failingSince: number | null = null
    let alerted = false
    return async () => {
      try {
        await run()
      } catch (err) {
        failingSince ??= now()
        const minutes = Math.round((now() - failingSince) / 60_000)
        if (!alerted && now() - failingSince >= afterMs) {
          alerted = true
          notify(`⚠️ ${label} lleva ${minutes} minutos fallando. El worker sigue vivo, pero lo programado puede no estar saliendo.\n\nError: ${describe(err)}`)
        }
        throw err
      }
      if (alerted) notify(`✅ ${label} volvió a funcionar.`)
      failingSince = null
      alerted = false
    }
  }
}
