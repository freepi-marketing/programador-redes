// Programa una publicación de prueba y sigue su estado (--en: minutos de 1 a 10080, por defecto 1). Uso:
// pnpm --filter @programador/worker publicar-prueba --cuenta <id> --formato reel --equipo tu@correo --medios <id1,id2> --texto "Hola" --en 2
import { parseArgs } from 'node:util'
import { createServiceClient } from '@programador/db'
import { z } from 'zod'

const FORMATS = ['post', 'carousel', 'reel', 'story', 'video'] as const
const FINAL = ['published', 'failed', 'expired', 'paused', 'needs_review']
const MAX_MINUTES = 7 * 24 * 60

const { values } = parseArgs({
  options: {
    cuenta: { type: 'string' },
    formato: { type: 'string' },
    equipo: { type: 'string' },
    medios: { type: 'string', default: '' },
    texto: { type: 'string', default: '' },
    en: { type: 'string', default: '1' },
    'no-seguir': { type: 'boolean', default: false },
  },
})

const format = z.enum(FORMATS).safeParse(values.formato)
const minutes = z.coerce.number().finite().min(1).max(MAX_MINUTES).safeParse(values.en)
if (!values.cuenta || !values.equipo || !format.success || !minutes.success) {
  console.error('Uso: publicar-prueba --cuenta <social_account_id> --formato <post|carousel|reel|story|video> --equipo <correo> [--medios id1,id2] [--texto "..."] [--en <minutos> (1 a 10080; por defecto 1)]')
  process.exit(1)
}

const env = z.object({ SUPABASE_URL: z.string().url(), SUPABASE_SERVICE_ROLE_KEY: z.string().min(1) }).parse(process.env)
const db = createServiceClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
const fail = (msg: string): never => {
  console.error(msg)
  process.exit(1)
}

const { data: account } = await db.from('social_accounts').select('id, brand_id, network, display_name').eq('id', values.cuenta).maybeSingle()
if (!account) fail('No existe esa cuenta.')
const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 })
const actor = users?.users.find((u) => u.email?.toLowerCase() === values.equipo!.toLowerCase())
if (!actor) fail('No existe un usuario con ese correo.')

const scheduledAt = new Date(Date.now() + minutes.data * 60_000).toISOString()
const { data: post, error: postError } = await db
  .from('posts')
  .insert({ brand_id: account!.brand_id, base_caption: values.texto, scheduled_at: scheduledAt, created_by: actor!.id })
  .select('id')
  .single()
if (postError) fail(postError.message)
const { data: target, error: targetError } = await db
  .from('post_targets')
  .insert({ post_id: post!.id, brand_id: account!.brand_id, social_account_id: account!.id, format: format.data })
  .select('id')
  .single()
if (targetError) fail(targetError.message)
const mediaIds = values.medios!.split(',').map((s) => s.trim()).filter(Boolean)
if (mediaIds.length) {
  const { error } = await db
    .from('post_target_media')
    .insert(mediaIds.map((id, position) => ({ post_target_id: target!.id, brand_id: account!.brand_id, media_asset_id: id, position })))
  if (error) fail(error.message)
}
const { error: scheduleError } = await db.rpc('schedule_post_as', { p_post_id: post!.id, p_actor: actor!.id })
if (scheduleError) fail(`No se pudo programar: ${scheduleError.message}`)

console.log(`Programado en ${account!.network} (${account!.display_name}) para ${scheduledAt}. Destino ${target!.id}`)
if (values['no-seguir']) process.exit(0)

let last = ''
for (;;) {
  const { data: t } = await db.from('post_targets').select('status, attempts, last_error, permalink').eq('id', target!.id).single()
  const line = `${t!.status} (intentos ${t!.attempts})${t!.last_error ? ` — ${t!.last_error}` : ''}${t!.permalink ? ` — ${t!.permalink}` : ''}`
  if (line !== last) console.log(`${new Date().toLocaleTimeString()} ${line}`)
  last = line
  if (FINAL.includes(t!.status)) break
  await new Promise((r) => setTimeout(r, 10_000))
}
