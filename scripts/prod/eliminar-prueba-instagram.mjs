// Prueba de borrado en Instagram por API (etapa 0d, tarea 13). Se corre dentro del contenedor del worker:
//   ssh deploy@77.42.14.27 'docker exec -i -e CODIGO=<código del reel> programador-worker-1 node --input-type=module' < scripts/prod/eliminar-prueba-instagram.mjs
// Sin BORRAR=1 solo muestra qué encontró. Con BORRAR=1 la borra en Instagram y la marca como eliminada en el Planner.
// Nunca imprime tokens ni llaves.

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, META_APP_SECRET, META_GRAPH_VERSION = 'v26.0', CODIGO, BORRAR } = process.env
if (!CODIGO) throw new Error('Falta CODIGO (el código del reel en el enlace, p. ej. DgZap58RKoN).')
const { createHmac } = await import('node:crypto')

const headers = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' }
async function rest(path, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } })
  const text = await res.text()
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}

const targets = await rest(`post_targets?select=id,post_id,status,external_id,permalink,social_account_id&permalink=ilike.*${encodeURIComponent(CODIGO)}*`)
if (targets.length !== 1) throw new Error(`Se esperaba 1 destino con ese código y hay ${targets.length}.`)
const t = targets[0]
const [account] = await rest(`social_accounts?select=network,display_name,status,meta,access_token_secret_id&id=eq.${t.social_account_id}`)
const viaInstagram = account.meta?.login === 'instagram'
console.log(JSON.stringify({
  destino: t.id, publicacion: t.post_id, estado: t.status, media_id: t.external_id, enlace: t.permalink,
  cuenta: account.display_name, red: account.network, camino: viaInstagram ? 'graph.instagram.com' : 'graph.facebook.com',
}, null, 2))
if (account.network !== 'instagram') throw new Error('No es un destino de Instagram.')
if (t.status !== 'published' || !t.external_id) throw new Error('El destino no está publicado o no tiene id de Instagram.')
if (BORRAR !== '1') { console.log('Solo lectura. Para borrarla, vuelve a correrlo con -e BORRAR=1.'); process.exit(0) }

const token = await rest('rpc/vault_read_secret', { method: 'POST', body: JSON.stringify({ p_id: account.access_token_secret_id }) })
const url = new URL(`https://${viaInstagram ? 'graph.instagram.com' : 'graph.facebook.com'}/${META_GRAPH_VERSION}/${t.external_id}`)
url.searchParams.set('access_token', token)
if (!viaInstagram && META_APP_SECRET) url.searchParams.set('appsecret_proof', createHmac('sha256', META_APP_SECRET).update(token).digest('hex'))
const res = await fetch(url, { method: 'DELETE' })
const body = await res.json().catch(() => ({}))
if (!res.ok || body.error) {
  console.log(JSON.stringify({ resultado: 'error', status: res.status, codigo: body.error?.code, subcodigo: body.error?.error_subcode, mensaje: body.error?.message }, null, 2))
  process.exit(1)
}
console.log(JSON.stringify({ resultado: 'borrada en Instagram', respuesta: body }))
await rest('rpc/mark_target_removed_as', { method: 'POST', body: JSON.stringify({ p_target_id: t.id, p_actor: null, p_mode: 'api' }) })
console.log('Marcada como eliminada en el Planner.')
