import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { TelegramError } from '../notify/telegram'
import { notifyTelegram } from './notify-telegram'

type Row = Record<string, unknown>
type Pending = Partial<Record<'targets' | 'approvals' | 'teamShares' | 'milestones' | 'comments' | 'reconnects' | 'expiring' | 'resurgences', Row[]>>

const VIEW = { telegram_pending_targets: 'targets', telegram_pending_milestones: 'milestones', telegram_pending_comments: 'comments', telegram_pending_reconnects: 'reconnects', telegram_pending_team_shares: 'teamShares', telegram_pending_resurgences: 'resurgences' } as const
const keyOf = (r: Row) => `${r.kind}|${r.entity}|${r.threshold}`

/** Base falsa: las vistas se comportan como las reales, sin lo que ya tiene llave. */
function fakeDb(pending: Pending, opts: { first?: boolean; claimed?: string[]; onPrepare?: () => void } = {}) {
  const claimed = new Set(opts.claimed ?? [])
  const notified: unknown[] = []
  const log: string[] = []
  const kindOf: Record<string, (r: Row) => string> = {
    targets: (r) => `${r.kind}|${r.entity}|0`,
    teamShares: (r) => `team_share|${r.entity}|0`,
    milestones: (r) => `milestone|${r.entity}|${r.threshold}`,
    comments: (r) => `comment|${r.entity}|0`,
    reconnects: (r) => `needs_reconnect|${r.entity}|0`,
    // La vista real no filtra lo avisado: la marca es la que saca la fila.
    resurgences: (r) => `sin-filtro|${r.entity}`,
  }
  const db = {
    rpc: async (name: string) => {
      log.push(`rpc:${name}`)
      opts.onPrepare?.()
      return { data: opts.first ?? false, error: null }
    },
    from(table: string) {
      if (table in VIEW) {
        const name = VIEW[table as keyof typeof VIEW]
        const q = {
          select: () => q,
          order: () => q,
          limit: async (n: number) => ({ data: (pending[name] ?? []).filter((r) => !claimed.has(kindOf[name]!(r))).slice(0, n), error: null }),
        }
        return q
      }
      if (table === 'notifications_sent') {
        return {
          upsert: (rows: Row[]) => ({
            select: async () => {
              const fresh = rows.filter((r) => !claimed.has(keyOf(r)))
              for (const r of fresh) { claimed.add(keyOf(r)); log.push(`claim:${keyOf(r)}`) }
              return { data: fresh, error: null }
            },
          }),
          delete: () => {
            const filters: Record<string, unknown> = {}
            const q = {
              eq(c: string, v: unknown) { filters[c] = v; return q },
              in: async (_c: string, values: string[]) => {
                for (const entity of values) { claimed.delete(`${filters.kind}|${entity}|${filters.threshold}`); log.push(`release:${entity}`) }
                return { error: null }
              },
            }
            return q
          },
        }
      }
      if (table === 'social_accounts') {
        // Perfiles de LinkedIn por vencer: ninguno, salvo que la prueba los dé.
        const q = { select: () => q, eq: () => q, lt: async () => ({ data: pending.expiring ?? [], error: null }) }
        return q
      }
      if (table === 'post_targets') {
        const q = { select: () => q, eq: () => q, is: () => q, gte: () => q, limit: async () => ({ data: pending.approvals ?? [], error: null }) }
        return q
      }
      if (table === 'post_comments') {
        return { update: () => ({ in: async (_c: string, ids: unknown[]) => { notified.push(...ids); return { error: null } } }) }
      }
      if (table === 'post_view_baselines') {
        return { update: (row: Row) => ({ eq: async (_c: string, entity: string) => { log.push(`marca:${entity}=${row.views}`); return { error: null } } }) }
      }
      throw new Error(`tabla inesperada ${table}`)
    },
  }
  return { db: db as unknown as Db, claimed, notified, log }
}

function telegramOk(fail?: (text: string, n: number) => TelegramError | null) {
  const sent: string[] = []
  let n = 0
  return {
    sent,
    paused: vi.fn(() => false),
    send: vi.fn(async (text: string) => {
      const err = fail?.(text, ++n)
      if (err) throw err
      sent.push(text)
    }),
  }
}

const quiet = { error: vi.fn(), log: vi.fn() }
const run = (db: Db, telegram: ReturnType<typeof telegramOk>, siteUrl: string | undefined = 'https://panel.test/') => notifyTelegram({ db, telegram, siteUrl, log: quiet })

const base = { brand: 'Freeleads', network: 'instagram', account: '@free' }
const published = (id = 't1', extra: Row = {}): Row => ({ ...base, kind: 'target_published', entity: id, post_id: 'p1', permalink: 'https://ig/1', last_error: null, ...extra })
const failed = (id = 't2', extra: Row = {}): Row => ({ ...base, kind: 'target_failed', entity: id, post_id: 'p2', permalink: null, last_error: 'Meta dijo que no', ...extra })
const milestone = (id = 'instagram:a:p1', extra: Row = {}): Row => ({ ...base, entity: id, threshold: 5000, views: 7123, saves: 12, shares: null, permalink: 'https://ig/1', external_id: 'a', ...extra })
const comment = (id: string, external = 'a', extra: Row = {}): Row => ({ ...base, id, entity: `instagram:${external}:${id}`, external_id: external, author_name: 'ana', text: `texto-${id}`, commented_at: '2026-10-31T10:00:00Z', ...extra })
const reconnect = (): Row => ({ ...base, entity: 'instagram:a', external_id: 'a' })

const resurgence = (extra: Row = {}): Row => ({ ...base, entity: 'instagram:a:p9', threshold: 2000, since: '2026-11-03T18:00:00Z', views: 3234, gained: 1234, permalink: 'https://ig/9', published_at: new Date(Date.now() - 47.5 * 86_400_000).toISOString(), external_id: 'a', ...extra })

describe('repuntes', () => {
  it('avisa con los días, lo ganado y sube la marca', async () => {
    const { db, log } = fakeDb({ resurgences: [resurgence()] })
    const telegram = telegramOk()
    await run(db, telegram)
    const [title, gained, , who] = telegram.sent[0]!.split('\n')
    expect(title).toBe('📈 Una publicación de hace 47 días está repuntando')
    expect(gained).toBe('Ganó 1,234 vistas desde el 3 de noviembre: pasó de 2,000 a 3,234.')
    expect(who).toBe('Freeleads en Instagram (@free)')
    expect(telegram.sent[0]).toContain('https://ig/9')
    expect(log).toContain('marca:instagram:a:p9=3234')
  })

  it('si ya se avisó contra esa marca no repite el mensaje, pero sí sube la marca', async () => {
    const { db, log } = fakeDb({ resurgences: [resurgence()] }, { claimed: ['resurgence|instagram:a:p9|2000'] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.send).not.toHaveBeenCalled()
    expect(log).toContain('marca:instagram:a:p9=3234')
  })

  it('si Telegram falla y toca reintentar, la marca se queda donde estaba', async () => {
    const { db, log } = fakeDb({ resurgences: [resurgence()] })
    const telegram = telegramOk(() => new TelegramError('sin red', 'retry'))
    await run(db, telegram)
    expect(log.some((l) => l.startsWith('marca:'))).toBe(false)
    expect(log).toContain('release:instagram:a:p9')
  })
})

describe('activación', () => {
  it('la primera corrida prepara y no envía nada, aunque haya pendientes', async () => {
    const { db, log } = fakeDb({ targets: [published()], comments: [comment('c1')] }, { first: true })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.send).not.toHaveBeenCalled()
    expect(log).toEqual(['rpc:telegram_prepare'])
  })

  it('en pausa no toca la base', async () => {
    const { db, log } = fakeDb({ targets: [published()] })
    const telegram = telegramOk()
    telegram.paused.mockReturnValue(true)
    await run(db, telegram)
    expect(log).toEqual([])
    expect(telegram.send).not.toHaveBeenCalled()
  })
})

describe('mensajes', () => {
  it('publicado: marca, red, cuenta y enlace', async () => {
    const { db } = fakeDb({ targets: [published()] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).toBe('🚀 ¡Ya salió!\nFreeleads en Instagram (@free)\nhttps://ig/1')
  })

  it('falló y revisar: con el error y enlace al panel; sin SITE_URL, sin enlace', async () => {
    const { db } = fakeDb({ targets: [failed(), failed('t3', { kind: 'target_review', post_id: 'p3' })] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).toBe('⚠️ Esta publicación no salió\nFreeleads en Instagram (@free)\nMotivo: Meta dijo que no\nhttps://panel.test/posts/p2')
    expect(telegram.sent[1]).toContain('No sabemos si salió')

    const sinSitio = fakeDb({ targets: [failed()] })
    const otro = telegramOk()
    await notifyTelegram({ db: sinSitio.db, telegram: otro, log: quiet })
    expect(otro.sent[0]).not.toContain('http')
  })

  it('el error se limpia de tokens y se recorta', async () => {
    const { db } = fakeDb({ targets: [failed('t2', { last_error: `https://g/x?access_token=abc123 ${'x'.repeat(900)}` })] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).not.toContain('abc123')
    expect(telegram.sent[0]!.length).toBeLessThan(700)
  })

  it('hito: vistas legibles, guardados y compartidos', async () => {
    const { db } = fakeDb({ milestones: [milestone('instagram:a:p1', { published_at: '2026-10-22T02:00:00Z' })] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).toBe('🚀 ¡5 mil vistas!\nEstá conectando con la gente.\n\nFreeleads en Instagram (@free)\n📅 Publicada el 21 de octubre de 2026\n👀 7,123 vistas · 🔖 12 guardados\nhttps://ig/1')
  })

  it('comentario: autor, texto y enlace a la bandeja; texto que parece formato va tal cual', async () => {
    const { db, notified } = fakeDb({ comments: [comment('c1', 'a', { text: '<b>*hola*</b>', author_name: null })] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).toBe('💬 Alguien comentó\nFreeleads en Instagram\n<b>*hola*</b>\nhttps://panel.test/bandeja')
    expect(notified).toEqual(['c1'])
  })

  it('avisa que la respuesta automática falló; lo cancelado avisa como siempre', async () => {
    const { db } = fakeDb({ comments: [comment('c1', 'a', { auto_state: 'failed' }), comment('c2', 'a', { auto_state: 'cancelled' })] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).toContain('⚠️ La respuesta automática falló; respóndelo desde la Bandeja.')
    expect(telegram.sent[1]).not.toContain('automática')
  })

  it('comentario largo se recorta; vacío no deja el mensaje raro', async () => {
    const { db } = fakeDb({ comments: [comment('c1', 'a', { text: 'y'.repeat(2000) }), comment('c2', 'a', { text: '' })] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]!.length).toBeLessThan(700)
    expect(telegram.sent[1]).toContain('(sin texto)')
  })

  it('reconectar', async () => {
    const { db } = fakeDb({ reconnects: [reconnect()] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).toBe('🔌 Hay que reconectar esta cuenta\nFreeleads en Instagram (@free)\nhttps://panel.test/brands')
  })
})

describe('comentarios en lote', () => {
  it('5 de una cuenta van uno por uno; 6 van en un resumen y quedan marcados', async () => {
    const five = fakeDb({ comments: ['1', '2', '3', '4', '5'].map((i) => comment(i)) })
    const a = telegramOk()
    await run(five.db, a)
    expect(a.sent).toHaveLength(5)

    const six = fakeDb({ comments: ['1', '2', '3', '4', '5', '6'].map((i) => comment(i)) })
    const b = telegramOk()
    await run(six.db, b)
    expect(b.sent).toEqual(['💬 ¡6 comentarios nuevos!\nFreeleads en Instagram (@free)\nhttps://panel.test/bandeja'])
    expect(six.notified).toHaveLength(6)
    expect([...six.claimed]).toHaveLength(6)
  })

  it('el lote se cuenta por cuenta', async () => {
    const { db } = fakeDb({ comments: [...['1', '2', '3', '4', '5', '6'].map((i) => comment(i, 'a')), comment('7', 'b')] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent).toHaveLength(2)
  })
})

describe('una sola vez', () => {
  it('la llave se inserta antes de enviar', async () => {
    const { db, log } = fakeDb({ targets: [published()] })
    const order: string[] = []
    const telegram = telegramOk()
    telegram.send.mockImplementation(async () => { order.push(...log) })
    await run(db, telegram)
    expect(order).toContain('claim:target_published|t1|0')
  })

  it('reiniciar el worker no repite', async () => {
    const state = fakeDb({ targets: [published()], milestones: [milestone()], comments: [comment('c1')], reconnects: [reconnect()] })
    const first = telegramOk()
    await run(state.db, first)
    expect(first.sent).toHaveLength(4)
    const afterRestart = telegramOk()
    await run(state.db, afterRestart)
    expect(afterRestart.send).not.toHaveBeenCalled()
  })

  it('un corte durante el envío pierde ese mensaje y no lo repite', async () => {
    const state = fakeDb({ targets: [published()] })
    const crash = telegramOk()
    crash.send.mockImplementation(() => new Promise(() => {}))
    void run(state.db, crash)
    await vi.waitFor(() => expect(crash.send).toHaveBeenCalled())
    const next = telegramOk()
    await run(state.db, next)
    expect(next.send).not.toHaveBeenCalled()
  })

  it('fallo claro: libera la llave, se detiene y sale en la siguiente corrida', async () => {
    const state = fakeDb({ targets: [published('t1'), published('t2')] })
    const bad = telegramOk(() => new TelegramError('caído', 'retry'))
    await run(state.db, bad)
    expect(bad.send).toHaveBeenCalledTimes(1)
    expect([...state.claimed]).toEqual([])
    const good = telegramOk()
    await run(state.db, good)
    expect(good.sent).toHaveLength(2)
  })

  it('fallo claro en un resumen libera todas las llaves y no marca', async () => {
    const state = fakeDb({ comments: ['1', '2', '3', '4', '5', '6'].map((i) => comment(i)) })
    await run(state.db, telegramOk(() => new TelegramError('caído', 'retry')))
    expect([...state.claimed]).toEqual([])
    expect(state.notified).toEqual([])
  })

  it('tiempo agotado: conserva la llave y se detiene', async () => {
    const state = fakeDb({ targets: [published('t1'), published('t2')] })
    const bad = telegramOk(() => new TelegramError('tiempo', 'ambiguous'))
    await run(state.db, bad)
    expect(bad.send).toHaveBeenCalledTimes(1)
    expect([...state.claimed]).toEqual(['target_published|t1|0'])
  })

  it('mensaje rechazado: conserva la llave y sigue con el resto', async () => {
    const state = fakeDb({ targets: [published('t1'), published('t2')] })
    const telegram = telegramOk((_t, n) => (n === 1 ? new TelegramError('muy largo', 'bad_message') : null))
    await run(state.db, telegram)
    expect(telegram.sent).toHaveLength(1)
    expect(state.claimed.size).toBe(2)
  })

  it('lo que Telegram no acepta no se propaga: la corrida termina sin lanzar', async () => {
    const state = fakeDb({ targets: [published()] })
    await expect(run(state.db, telegramOk(() => new TelegramError('caído', 'retry')))).resolves.toBeUndefined()
  })
})

describe('tope por corrida', () => {
  it('máximo 20; el resto sale después, primero lo urgente', async () => {
    const state = fakeDb({
      reconnects: [reconnect()],
      targets: Array.from({ length: 25 }, (_, i) => published(`t${i}`)),
    })
    const a = telegramOk()
    await run(state.db, a)
    expect(a.sent).toHaveLength(20)
    expect(a.sent[0]).toContain('reconectar')
    const b = telegramOk()
    await run(state.db, b)
    expect(b.sent).toHaveLength(6)
  })
})

describe('comentarios en anuncios', () => {
  it('el aviso dice en qué anuncio; el orgánico no menciona nada', async () => {
    const { db } = fakeDb({ comments: [comment('c1', 'a', { ad_name: 'Promo noviembre' }), comment('c2', 'a', { ad_name: null })] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).toContain('📣 En anuncio: Promo noviembre')
    expect(telegram.sent[1]).not.toContain('anuncio')
  })

  it('el resumen de muchos dice cuántos son de anuncios', async () => {
    const many = Array.from({ length: 6 }, (_, i) => comment(`c${i}`, 'a', { ad_name: i < 2 ? 'Promo' : null }))
    const { db } = fakeDb({ comments: many })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).toContain('2 en anuncios')
  })
})

describe('avisos de anuncios', () => {
  const notice = (kind: string, entity: string, text: string) => ({ kind, entity, threshold: 80, text })
  const withAds = (db: Db, telegram: ReturnType<typeof telegramOk>, adNotices: () => Promise<{ alerts: never[] | ReturnType<typeof notice>[]; summary: ReturnType<typeof notice> | null }>) =>
    notifyTelegram({ db, telegram, log: quiet, adNotices })

  it('van tras lo urgente y antes de hitos y comentarios; el resumen tras las alertas', async () => {
    const { db } = fakeDb({ reconnects: [reconnect()], milestones: [milestone()], comments: [comment('c1')] })
    const telegram = telegramOk()
    await withAds(db, telegram, async () => ({ alerts: [notice('ad_cap', 'e1', 'ALERTA')], summary: notice('ad_summary', 'e2', 'RESUMEN') }))
    const order = telegram.sent.map((t) => (t.includes('reconectar') ? 'r' : t === 'ALERTA' ? 'a' : t === 'RESUMEN' ? 's' : t.includes('vistas') ? 'm' : 'c'))
    expect(order).toEqual(['r', 'a', 's', 'm', 'c'])
  })

  it('la llave evita repetir', async () => {
    const { db } = fakeDb({}, { claimed: ['ad_cap|e1|80'] })
    const telegram = telegramOk()
    await withAds(db, telegram, async () => ({ alerts: [notice('ad_cap', 'e1', 'ALERTA')], summary: null }))
    expect(telegram.send).not.toHaveBeenCalled()
  })

  it('un fallo reintentable libera la llave', async () => {
    const { db, claimed } = fakeDb({})
    const telegram = telegramOk(() => new TelegramError('no salió', 'retry'))
    await withAds(db, telegram, async () => ({ alerts: [notice('ad_cap', 'e1', 'ALERTA')], summary: null }))
    expect(claimed.has('ad_cap|e1|80')).toBe(false)
  })

  it('respeta el tope por corrida: el resumen queda fuera si no cabe', async () => {
    const { db } = fakeDb({})
    const telegram = telegramOk()
    const alerts = Array.from({ length: 20 }, (_, i) => notice('ad_cap', `e${i}`, `A${i}`))
    await withAds(db, telegram, async () => ({ alerts, summary: notice('ad_summary', 's', 'RESUMEN') }))
    expect(telegram.sent).toHaveLength(20)
    expect(telegram.sent).not.toContain('RESUMEN')
  })

  it('si fallan, lo demás sigue', async () => {
    const { db } = fakeDb({ comments: [comment('c1')] })
    const telegram = telegramOk()
    await withAds(db, telegram, async () => { throw new Error('base caída') })
    expect(telegram.sent).toHaveLength(1)
  })

  it('en la corrida de activación ni se piden', async () => {
    const { db } = fakeDb({}, { first: true })
    const adNotices = vi.fn(async () => ({ alerts: [], summary: null }))
    await withAds(db, telegramOk(), adNotices)
    expect(adNotices).not.toHaveBeenCalled()
  })
})

describe('mensaje para el equipo', () => {
  const links = [{ network: 'instagram', permalink: 'https://ig/1' }, { network: 'facebook', permalink: 'https://fb/1' }, { network: 'tiktok', permalink: 'https://tt/1' }]
  const share = { entity: 'post-1', brand: 'Freeleads', links }

  it('junta los links de la publicación en un solo mensaje, después del aviso de publicado', async () => {
    const { db, log } = fakeDb({ targets: [published()], teamShares: [share] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent).toHaveLength(2)
    expect(telegram.sent[0]).toContain('¡Ya salió!')
    const text = telegram.sent[1]!
    expect(text).toContain('🚀 ¡Ya salió lo nuevo de Freeleads!')
    expect(text).toContain('📸 Instagram: https://ig/1')
    expect(text).toContain('📘 Facebook: https://fb/1')
    expect(text).toContain('🎵 TikTok: https://tt/1')
    expect(log).toContain('claim:team_share|post-1|0')
  })

  it('no repite un mensaje ya enviado', async () => {
    const { db } = fakeDb({ teamShares: [share] }, { claimed: ['team_share|post-1|0'] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent).toHaveLength(0)
  })

  it('usa siempre el mismo texto para la misma publicación', async () => {
    const first = telegramOk()
    await run(fakeDb({ teamShares: [share] }).db, first)
    const second = telegramOk()
    await run(fakeDb({ teamShares: [share] }).db, second)
    expect(first.sent[0]).toBe(second.sent[0])
  })

  it('libera la llave si Telegram falla para reintentar', async () => {
    const { db, claimed } = fakeDb({ teamShares: [share] })
    const telegram = telegramOk(() => new TelegramError('caído', 'retry'))
    await run(db, telegram)
    expect(claimed.has('team_share|post-1|0')).toBe(false)
  })
})

describe('LinkedIn por vencer', () => {
  it('avisa una vez por vencimiento con la fecha', async () => {
    const expiring = [{ id: 'li1', display_name: 'Ana López', token_expires_at: '2026-11-12T18:00:00.000Z', brands: { name: 'Freeleads' } }]
    const { db, log } = fakeDb({ expiring })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).toContain('Freeleads en LinkedIn (Ana López)')
    expect(telegram.sent[0]).toContain('12 de noviembre de 2026')
    expect(log.some((l) => l.startsWith('claim:token_expiring|li1|'))).toBe(true)
  })
})

describe('mensaje para el equipo con IA', () => {
  const share = { entity: 'post-1', brand: 'Freeleads', links: [{ network: 'instagram', permalink: 'https://ig/1' }], caption: 'Cómo vender más con WhatsApp' }
  it('usa el texto de la IA con la marca, las redes y el texto de la publicación', async () => {
    const writeAsk = vi.fn(async () => '¡Ya está el post de WhatsApp! Denle amor con like y compártanlo 💬')
    const telegram = telegramOk()
    await notifyTelegram({ db: fakeDb({ teamShares: [share] }).db, telegram, writeAsk, log: quiet })
    expect(writeAsk).toHaveBeenCalledWith({ brand: 'Freeleads', networks: ['Instagram'], caption: 'Cómo vender más con WhatsApp' })
    expect(telegram.sent[0]).toContain('Denle amor con like')
    expect(telegram.sent[0]).toContain('📸 Instagram: https://ig/1')
  })
  it('si la IA no responde, sale un texto fijo', async () => {
    const telegram = telegramOk()
    await notifyTelegram({ db: fakeDb({ teamShares: [share] }).db, telegram, writeAsk: async () => null, log: quiet })
    expect(telegram.sent[0]).toContain('🚀 ¡Ya salió lo nuevo de Freeleads!')
    expect(telegram.sent[0]).toMatch(/like|reaccionar|reaccionando/)
  })
})

describe('aviso de publicaciones por aprobar', () => {
  it('agrupa las redes de una publicación en un solo mensaje con enlace directo y no repite', async () => {
    const post = { id: 'p-1', base_caption: 'Promo de verano en Dublín', scheduled_at: '2026-12-15T16:00:00Z', updated_at: new Date().toISOString(), deleted_at: null, brands: { name: 'SEAL Internacional' } }
    const { db } = fakeDb({
      approvals: [
        { post_id: 'p-1', social_accounts: { network: 'instagram', display_name: '@seal.internacional' }, posts: post },
        { post_id: 'p-1', social_accounts: { network: 'facebook', display_name: 'SEAL' }, posts: post },
      ],
    })
    const telegram = telegramOk()
    await notifyTelegram({ db, telegram, siteUrl: 'https://panel.test', log: quiet })
    await notifyTelegram({ db, telegram, siteUrl: 'https://panel.test', log: quiet })
    expect(telegram.sent).toHaveLength(1)
    expect(telegram.sent[0]).toContain('📝 Nueva publicación por aprobar')
    expect(telegram.sent[0]).toContain('SEAL Internacional')
    expect(telegram.sent[0]).toContain('Instagram (@seal.internacional)')
    expect(telegram.sent[0]).toContain('Facebook (SEAL)')
    expect(telegram.sent[0]).toContain('Promo de verano en Dublín')
    expect(telegram.sent[0]).toContain('https://panel.test/posts/p-1')
  })
})
