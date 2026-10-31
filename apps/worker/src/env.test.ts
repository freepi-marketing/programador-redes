import { afterEach, describe, expect, it, vi } from 'vitest'
import { workerEnv } from './env'

const base = { SUPABASE_URL: 'http://x.test', SUPABASE_SERVICE_ROLE_KEY: 'k', R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_BUCKET: 'd', META_APP_SECRET: 'e' }
const load = (extra: Record<string, string>) => {
  for (const [k, v] of Object.entries({ TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '', SITE_URL: '', ...base, ...extra })) vi.stubEnv(k, v)
  return workerEnv()
}
afterEach(() => vi.unstubAllEnvs())

describe('workerEnv', () => {
  it('Telegram y SITE_URL son opcionales; vacío es no tenerlos', () => {
    const env = load({})
    expect(env.TELEGRAM_BOT_TOKEN).toBeUndefined()
    expect(env.TELEGRAM_CHAT_ID).toBeUndefined()
    expect(env.SITE_URL).toBeUndefined()
  })

  it('una SITE_URL mala no tumba el worker', () => {
    expect(load({ SITE_URL: 'no es url' }).SITE_URL).toBeUndefined()
    expect(load({ SITE_URL: 'https://panel.test' }).SITE_URL).toBe('https://panel.test')
  })
})
