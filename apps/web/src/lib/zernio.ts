import 'server-only'
import { createZernioClient, type ZernioAccount } from '@programador/publishers'
import { serverEnv } from '@/lib/env'

export function zernioEnabled(): boolean {
  return Boolean(serverEnv().ZERNIO_API_KEY)
}

export function zernioKey(): string {
  const key = serverEnv().ZERNIO_API_KEY
  if (!key) throw new Error('Falta ZERNIO_API_KEY')
  return key
}

/** Cuentas de TikTok activas en Zernio. */
export async function listZernioTikTok(): Promise<ZernioAccount[]> {
  const accounts = await createZernioClient(zernioKey(), { timeoutMs: 20_000 }).listAccounts('tiktok')
  return accounts.filter((a) => a.isActive !== false)
}
