// Prueba de borrado en Instagram por API (etapa 0d, tarea 13). Se corre dentro del contenedor del worker:
//   ssh deploy@77.42.14.27 'docker exec -i -e CODIGO=<código del reel> programador-worker-1 node --input-type=module' < scripts/prod/eliminar-prueba-instagram.mjs
// Sin BORRAR=1 solo muestra qué encontró. Con BORRAR=1 la borra en Instagram y la marca como eliminada en el Planner.
// Nunca imprime tokens ni llaves.

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, META_APP_SECRET, META_GRAPH_VERSION = 'v26.0', CODIGO, BORRAR, DIAGNOSTICO } = process.env
if (!CODIGO) throw new Error('Falta CODIGO (el código del reel en el enlace, p. ej. DgZap58RKoN).')
const { createHmac } = await import('node:crypto')

const headers = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' }
async function rest(path, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } })
  const text = await res.text()
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}

// 1) Por el enlace guardado al publicar desde el Planner. 2) Si no, por Estadísticas (también lo publicado desde la app),
// y con su id se busca si el Planner la publicó (a veces el destino no guarda el enlace).
const code = encodeURIComponent(CODIGO)
let targets = await rest(`post_targets?select=id,post_id,status,external_id,permalink,social_account_id&permalink=ilike.*${code}*`)
let stat = null
if (!targets.length) {
  const stats = await rest(`post_stats?select=id,social_account_id,external_post_id,permalink,caption,removed_at&permalink=ilike.*${code}*`)
  if (stats.length !== 1) throw new Error(`No está en el Planner: hay ${targets.length} destinos y ${stats.length} filas de Estadísticas con ese código.`)
  stat = stats[0]
  targets = await rest(`post_targets?select=id,post_id,status,external_id,permalink,social_account_id&social_account_id=eq.${stat.social_account_id}&external_id=eq.${encodeURIComponent(stat.external_post_id)}`)
}
if (targets.length > 1) throw new Error(`Hay ${targets.length} destinos con ese código; no sé cuál.`)
const t = targets[0] ?? null
const accountId = t?.social_account_id ?? stat.social_account_id
const mediaId = t?.external_id ?? stat.external_post_id
const [account] = await rest(`social_accounts?select=network,display_name,status,meta,access_token_secret_id&id=eq.${accountId}`)
const viaInstagram = account.meta?.login === 'instagram'
console.log(JSON.stringify({
  origen: t ? 'publicada desde el Planner' : 'solo en Estadísticas (no la publicó el Planner)',
  destino: t?.id ?? null, publicacion: t?.post_id ?? null, estado: t?.status ?? null, media_id: mediaId,
  enlace: t?.permalink ?? stat?.permalink, texto: stat?.caption?.slice(0, 80) ?? null,
  cuenta: account.display_name, red: account.network, camino: viaInstagram ? 'graph.instagram.com' : 'graph.facebook.com',
}, null, 2))
if (account.network !== 'instagram') throw new Error('No es una cuenta de Instagram.')
if (!mediaId) throw new Error('No hay id de Instagram para borrarla.')
if (t && t.status !== 'published') throw new Error(`El destino está en estado ${t.status}, no publicado.`)
if (BORRAR !== '1' && DIAGNOSTICO !== '1') { console.log('Solo lectura. Para borrarla, vuelve a correrlo con -e BORRAR=1 (o -e DIAGNOSTICO=1 para ver los permisos del token).'); process.exit(0) }

const token = await rest('rpc/vault_read_secret', { method: 'POST', body: JSON.stringify({ p_id: account.access_token_secret_id }) })
if (DIAGNOSTICO === '1') {
  // Qué permisos dio Meta a este token. Solo se imprimen tipo, vigencia y permisos, nunca el token.
  const proof = META_APP_SECRET && !viaInstagram ? `&appsecret_proof=${createHmac('sha256', META_APP_SECRET).update(token).digest('hex')}` : ''
  const host = viaInstagram ? 'graph.instagram.com' : 'graph.facebook.com'
  const dbg = await fetch(`https://${host}/${META_GRAPH_VERSION}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(token)}${proof}`).then((r) => r.json()).catch((e) => ({ error: { message: String(e) } }))
  const d = dbg.data ?? {}
  console.log(JSON.stringify({
    tipo: d.type, valido: d.is_valid, app: d.application, vence: d.expires_at, acceso_a_datos_vence: d.data_access_expires_at,
    permisos: d.scopes, tiene_manage_contents: (d.scopes ?? []).includes('instagram_manage_contents'),
    por_objeto: (d.granular_scopes ?? []).filter((g) => g.scope.startsWith('instagram')).map((g) => ({ permiso: g.scope, objetos: g.target_ids?.length ?? 'todos' })),
    error: dbg.error?.message,
  }, null, 2))
  process.exit(0)
}
const url = new URL(`https://${viaInstagram ? 'graph.instagram.com' : 'graph.facebook.com'}/${META_GRAPH_VERSION}/${mediaId}`)
url.searchParams.set('access_token', token)
if (!viaInstagram && META_APP_SECRET) url.searchParams.set('appsecret_proof', createHmac('sha256', META_APP_SECRET).update(token).digest('hex'))
const res = await fetch(url, { method: 'DELETE' })
const body = await res.json().catch(() => ({}))
if (!res.ok || body.error) {
  console.log(JSON.stringify({ resultado: 'error', status: res.status, codigo: body.error?.code, subcodigo: body.error?.error_subcode, mensaje: body.error?.message }, null, 2))
  process.exit(1)
}
console.log(JSON.stringify({ resultado: 'borrada en Instagram', respuesta: body }))
if (t) {
  await rest('rpc/mark_target_removed_as', { method: 'POST', body: JSON.stringify({ p_target_id: t.id, p_actor: null, p_mode: 'api' }) })
} else {
  await rest(`post_stats?id=eq.${stat.id}`, { method: 'PATCH', body: JSON.stringify({ removed_at: new Date().toISOString() }) })
}
console.log('Marcada como eliminada en el Planner.')
