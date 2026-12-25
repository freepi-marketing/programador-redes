import { createReplySender, replyToComment } from '@programador/comments'
import { createServiceClient } from '@programador/db'
import { createFacebookPublisher, createGraphClient, createInstagramPublisher, createLinkedInPublisher, createLinkedInRemover, createMetaQuotaRecorder, createMetaRemover, createTikTokPublisher, INSTAGRAM_GRAPH_HOST, linkedInDeleter, type PublishContext } from '@programador/publishers'
import { createStorage } from '@programador/storage'
import { workerEnv } from './env'
import { createTelegram } from './notify/telegram'
import { createAdNotices } from './jobs/ad-notices'
import { createBrevoNotices } from './jobs/brevo-notices'
import { notifyTelegram } from './jobs/notify-telegram'
import { syncBrevo } from './jobs/sync-brevo'
import { sendAutoReplies, type AutoReply } from './jobs/auto-replies'
import { createDmSender, sendCommentDms, sendStoryDms } from './jobs/auto-dms'
import { abortAbandonedUploads, purgeExpiredOauthSessions } from './jobs/housekeeping'
import { probePendingMedia } from './jobs/probe-media'
import { purgePublishedMedia } from './jobs/purge-media'
import { refreshInstagramTokens } from './jobs/refresh-instagram-tokens'
import { syncAdInsights } from './jobs/sync-ad-insights'
import { syncAdPosts } from './jobs/sync-ad-posts'
import { syncAdSpend } from './jobs/sync-ad-spend'
import { syncPautaSpend } from './jobs/sync-pauta-spend'
import { refreshAvatars } from './jobs/refresh-avatars'
import { beat, createFailureWatch, registerWatchdog } from './jobs/watchdog'
import { createTeamAskWriter } from './notify/team-ask'
import { createReportInsightWriter } from './notify/report-insight'
import { sendWeeklyReports } from './jobs/weekly-report'
import { createCommentReaders, syncComments } from './jobs/sync-comments'
import { createStatsReaders, syncStats } from './jobs/sync-stats'
import { syncStories } from './jobs/sync-stories'
import { every, inBackground, runForever, singleFlight } from './loop'
import { publishDueTargets } from './publish/job'
import { createLoader } from './publish/load'
import { isInstagramLogin, routeInstagram } from './publish/route-instagram'
import { deliverStoryAssist } from './publish/story-assist'
import { removeTargets } from './jobs/remove-targets'
import { purgeTrash } from './jobs/purge-trash'
import { createStore } from './publish/store'

const env = workerEnv()
const db = createServiceClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
const storage = createStorage({
  accountId: env.R2_ACCOUNT_ID,
  accessKeyId: env.R2_ACCESS_KEY_ID,
  secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  bucket: env.R2_BUCKET,
})
const recordMetaQuota = createMetaQuotaRecorder(async (usage) => {
  await db.from('meta_app_quota').upsert({
    id: 1,
    call_count: usage.callCount,
    total_cputime: usage.totalCpuTime,
    total_time: usage.totalTime,
    peak_pct: usage.peakPct,
    updated_at: new Date().toISOString(),
  })
})
const graph = createGraphClient({ version: env.META_GRAPH_VERSION, appSecret: env.META_APP_SECRET, onResponse: recordMetaQuota })
// Las cuentas conectadas con login de Instagram hablan con graph.instagram.com (sin appsecret_proof de la app de Facebook).
const instagramGraph = createGraphClient({ version: env.META_GRAPH_VERSION, host: INSTAGRAM_GRAPH_HOST })
const publishers = {
  instagram: routeInstagram(createInstagramPublisher(graph), createInstagramPublisher(instagramGraph)),
  facebook: createFacebookPublisher(graph),
  tiktok: createTikTokPublisher(),
  linkedin: createLinkedInPublisher({ version: env.LINKEDIN_API_VERSION }),
}
const instagramRemovers = { viaFacebook: createMetaRemover(graph, 'instagram'), direct: createMetaRemover(instagramGraph, 'instagram') }
const removers = {
  facebook: createMetaRemover(graph, 'facebook'),
  // Mismo camino que al publicar: el login de Instagram habla con graph.instagram.com.
  // La base deja Instagram en modo manual (removal_mode) hasta probar el borrado en producción.
  instagram: { remove: (id: string, ctx: PublishContext) => (isInstagramLogin(ctx.meta) ? instagramRemovers.direct : instagramRemovers.viaFacebook).remove(id, ctx) },
  linkedin: createLinkedInRemover(linkedInDeleter(env.LINKEDIN_API_VERSION)),
}
const statsReaders = createStatsReaders(graph, instagramGraph)
const commentReaders = createCommentReaders(graph, instagramGraph)
// Mismo envío que la Bandeja y Claude; sin persona (userId null) y con la regla que lo encoló.
const sendReply = createReplySender({ graph, instagramGraph })
const sendDm = createDmSender({ graph, instagramGraph })
const autoReply: AutoReply = ({ commentId, text, ruleId }) =>
  replyToComment({ service: db, send: sendReply }, { commentId, text, userId: null, auto: { ruleId } })
const telegram = env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID ? createTelegram({ token: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID }) : null
const publishDeps = {
  db,
  load: createLoader(db, storage),
  publishers,
  store: createStore(db),
  assistStory: (loaded: Parameters<typeof deliverStoryAssist>[0] extends never ? never : import('./publish/engine').Loaded) =>
    deliverStoryAssist(
      {
        telegram,
        siteUrl: env.SITE_URL ?? '',
        brandName: loaded.brandName ?? '',
        accountName: loaded.accountName ?? '',
        network: loaded.network,
        postId: loaded.postId ?? '',
      },
      loaded.input,
    ),
}
const writeAsk = env.ANTHROPIC_API_KEY ? createTeamAskWriter(env.ANTHROPIC_API_KEY) : undefined
const writeInsight = env.ANTHROPIC_API_KEY ? createReportInsightWriter(env.ANTHROPIC_API_KEY) : undefined
// Avisa si publicar o procesar archivos se rompen aunque el worker siga vivo; sin bot, no hace nada.
const watched = telegram ? createFailureWatch({ send: (text) => telegram.send(text) }) : (_label: string, run: () => Promise<void>) => run
if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) await registerWatchdog(db, env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID)
const readAdSpend = singleFlight(() => syncAdSpend({ db, graph }))
const adNotices = createAdNotices({ db, siteUrl: env.SITE_URL, refreshSpend: readAdSpend })
const brevoNotices = createBrevoNotices({ db, siteUrl: env.SITE_URL })
const controller = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => controller.abort())

// Cola rápida (cada 5 s): cuando el webhook de Meta inserta un comentario o historia, la respuesta sale rápido y los DMs salen en goteo parejo sin solaparse.
const runAutoDms = singleFlight(async () => {
  await sendCommentDms({ db, send: sendDm })
  await sendStoryDms({ db, send: sendDm })
})
const fastAuto = singleFlight(async () => {
  await sendAutoReplies({ db, reply: autoReply })
  void runAutoDms().catch((err) => console.error('[auto-dms] error:', err instanceof Error ? err.message : err))
})
const fastTimer = setInterval(() => {
  fastAuto().catch((err) => console.error('[auto-fast] error:', err instanceof Error ? err.message : err))
}, 5_000)
controller.signal.addEventListener('abort', () => clearInterval(fastTimer), { once: true })

console.log(`worker iniciado (ciclo de ${env.LOOP_INTERVAL_MS} ms)`)
await runForever(
  [
    { name: 'probe-media', run: watched('Procesar archivos', () => probePendingMedia({ db, storage })) },
    { name: 'publish', run: watched('Publicar', () => publishDueTargets(publishDeps, 4, controller.signal)) },
    // Solo hay trabajo si alguien pidió eliminar algo; cada vuelta, para que se vea rápido en el panel.
    { name: 'remove-targets', run: watched('Eliminar de las redes', () => removeTargets({ db, removers })) },
    { name: 'purge-trash', run: every(24 * 60 * 60_000, () => purgeTrash(db, 30)) },
    { name: 'purge-oauth-sessions', run: every(60 * 60_000, () => purgeExpiredOauthSessions(db)) },
    { name: 'refresh-instagram-tokens', run: every(6 * 60 * 60_000, () => refreshInstagramTokens({ db })) },
    { name: 'abort-abandoned-uploads', run: every(60 * 60_000, () => abortAbandonedUploads(db, storage)) },
    { name: 'purge-media', run: every(24 * 60 * 60_000, () => purgePublishedMedia(db, storage, 30)) },
    { name: 'refresh-avatars', run: every(24 * 60 * 60_000, inBackground('refresh-avatars', () => refreshAvatars({ db, storage, graph, instagramGraph }))) },
    // En segundo plano: leer cien publicaciones por cuenta no debe retrasar lo programado.
    { name: 'sync-stats', run: every(10 * 60_000, inBackground('sync-stats', () => syncStats({ db, readers: statsReaders }))) },
    // Historias vivas (< 24 h): captura miniatura y métricas cada 30 min antes de que desaparezcan.
    { name: 'sync-stories', run: every(30 * 60_000, inBackground('sync-stories', async () => { await syncStories({ db, graph, instagramGraph }) })) },
    // Revisa cada 5 minutos, pero cada cuenta se lee como máximo cada 15: la cuota es la misma de publicar.
    { name: 'sync-comments', run: every(5 * 60_000, inBackground('sync-comments', () => syncComments({ db, readers: commentReaders }))) },
    // Cada vuelta y en segundo plano: lo que una regla encoló sale en el siguiente minuto.
    { name: 'auto-replies', run: watched('Respuestas automáticas', inBackground('auto-replies', async () => { await sendAutoReplies({ db, reply: autoReply }) })) },
    { name: 'auto-dms', run: watched('DMs automáticos', inBackground('auto-dms', runAutoDms)) },
    // Cada vuelta, para atender "Actualizar ahora"; solo llama a Meta si un anuncio lo necesita.
    { name: 'sync-ad-insights', run: inBackground('sync-ad-insights', () => syncAdInsights({ db, graph })) },
    // Revisa cada 5 minutos; cada cuenta publicitaria se lee como máximo cada hora (guardado en base: reiniciar no gasta).
    { name: 'sync-ad-posts', run: every(5 * 60_000, inBackground('sync-ad-posts', () => syncAdPosts({ db, graph, readers: commentReaders }))) },
    // Igual: revisa cada 5 minutos y cada cuenta se lee como máximo cada hora. Nunca toca lo programado.
    { name: 'sync-ad-spend', run: every(5 * 60_000, inBackground('sync-ad-spend', readAdSpend)) },
    { name: 'sync-pauta-spend', run: every(5 * 60_000, inBackground('sync-pauta-spend', () => syncPautaSpend({ db, graph }))) },
    { name: 'sync-brevo', run: every(10 * 60_000, inBackground('sync-brevo', () => syncBrevo({ db }))) },
    // En segundo plano: los envíos van espaciados y Telegram nunca debe retrasar lo programado.
    // 55 s y no 60: el ciclo dura un minuto con unos milisegundos de variación y no debe saltarse una vuelta.
    ...(telegram ? [{ name: 'notify-telegram', run: every(55_000, inBackground('notify-telegram', () => notifyTelegram({ db, telegram, siteUrl: env.SITE_URL, adNotices, brevoNotices, writeAsk }))) }] : []),
    // Reporte semanal: revisa cada 10 minutos y solo envía el lunes desde las 9:00, una vez por marca.
    ...(telegram ? [{ name: 'weekly-report', run: every(10 * 60_000, inBackground('weekly-report', () => sendWeeklyReports({ db, telegram, siteUrl: env.SITE_URL, writeInsight }))) }] : []),
    // Al final: si algo de arriba se queda colgado, el latido no llega y el vigilante de Supabase avisa.
    { name: 'heartbeat', run: () => beat(db) },
  ],
  env.LOOP_INTERVAL_MS,
  controller.signal,
)
console.log('worker detenido')
