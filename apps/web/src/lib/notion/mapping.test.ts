import { describe, expect, it } from 'vitest'
import {
  blocksToText, captionSections, contentTypeOf, dateColumnOf, isPublished, isUpcoming, missingColumns, networksOf, notionContext, notionPageUrl, parseNotionId, readPiece, scheduledAtOf, targetsFor,
  type NotionBlock, type NotionPage,
} from './mapping'

const rich = (text: string) => [{ plain_text: text }]
const page = (properties: Record<string, unknown>): NotionPage => ({ id: 'p1', properties })
const block = (type: string, text = '', extra: Partial<NotionBlock> = {}): NotionBlock =>
  ({ id: `${type}-${text}`, type, has_children: false, [type]: { rich_text: rich(text) }, ...extra })

describe('readPiece', () => {
  it('lee las propiedades de la pieza', () => {
    expect(readPiece(page({
      Pieza: { type: 'title', title: [{ plain_text: 'TOFU · ' }, { plain_text: 'Irlanda' }] },
      Fecha: { type: 'date', date: { start: '2026-11-05', time_zone: null } },
      Estado: { type: 'select', select: { name: '🎬 En producción' } },
      Formato: { type: 'select', select: { name: '🗂 Carrusel' } },
      Plataforma: { type: 'multi_select', multi_select: [{ name: '📸 Instagram' }, { name: '▶️ YouTube' }] },
    }))).toEqual({
      pageId: 'p1', title: 'TOFU · Irlanda', date: { start: '2026-11-05', timeZone: null },
      estado: '🎬 En producción', formato: '🗂 Carrusel', plataformas: ['📸 Instagram', '▶️ YouTube'],
    })
  })

  it('tolera propiedades vacías o ausentes', () => {
    expect(readPiece(page({ Fecha: { type: 'date', date: null }, Estado: { type: 'select', select: null } }))).toEqual({
      pageId: 'p1', title: null, date: null, estado: null, formato: null, plataformas: [],
    })
  })

  it('recorta un nombre muy largo y deja null si está en blanco', () => {
    expect(readPiece(page({ Pieza: { type: 'title', title: rich('x'.repeat(600)) } })).title).toHaveLength(500)
    expect(readPiece(page({ Pieza: { type: 'title', title: rich('  ') } })).title).toBeNull()
  })
})

describe('readPiece en calendarios de otras marcas', () => {
  it('encuentra el título por tipo, sea cual sea su nombre', () => {
    expect(readPiece(page({ Name: { type: 'title', title: rich('Post de mayo') } })).title).toBe('Post de mayo')
  })

  it('usa la única columna de fecha si ninguna se llama Fecha', () => {
    expect(readPiece(page({ Publicación: { type: 'date', date: { start: '2026-11-05' } } })).date?.start).toBe('2026-11-05')
  })

  it('prefiere Fecha aunque haya otras columnas de fecha', () => {
    expect(readPiece(page({
      Entrega: { type: 'date', date: { start: '2026-11-01' } },
      '📅 fecha': { type: 'date', date: { start: '2026-11-05' } },
    })).date?.start).toBe('2026-11-05')
  })

  it('con varias columnas de fecha y ninguna Fecha, no adivina', () => {
    expect(readPiece(page({
      Entrega: { type: 'date', date: { start: '2026-11-01' } },
      Revisión: { type: 'date', date: { start: '2026-11-02' } },
    })).date).toBeNull()
  })

  it('ignora una columna llamada Fecha que no es de tipo fecha', () => {
    expect(readPiece(page({
      Fecha: { type: 'rich_text', rich_text: rich('mañana') },
      Día: { type: 'date', date: { start: '2026-11-05' } },
    })).date?.start).toBe('2026-11-05')
  })

  it('lee Estado de tipo status, Formato múltiple y Plataforma de una sola opción', () => {
    expect(readPiece(page({
      Estado: { type: 'status', status: { name: 'Listo' } },
      Formato: { type: 'multi_select', multi_select: [{ name: 'Reel' }, { name: 'Carrusel' }] },
      Plataforma: { type: 'select', select: { name: 'Instagram' } },
    }))).toMatchObject({ estado: 'Listo', formato: 'Reel', plataformas: ['Instagram'] })
  })

  it('sin Estado, Formato ni Plataforma no falla', () => {
    expect(readPiece(page({ Name: { type: 'title', title: rich('x') }, Día: { type: 'date', date: { start: '2026-11-05' } } })))
      .toMatchObject({ estado: null, formato: null, plataformas: [] })
  })
})

describe('dateColumnOf', () => {
  it('Fecha, la única, ninguna o ambigua', () => {
    expect(dateColumnOf({ Otra: { type: 'date' }, Fecha: { type: 'date' } })).toEqual({ name: 'Fecha' })
    expect(dateColumnOf({ Día: { type: 'date' }, Nombre: { type: 'title' } })).toEqual({ name: 'Día' })
    expect(dateColumnOf({ Nombre: { type: 'title' } })).toEqual({ problem: 'no_date_column' })
    expect(dateColumnOf({ A: { type: 'date' }, B: { type: 'date' } })).toEqual({ problem: 'ambiguous_date_column' })
  })
})

describe('missingColumns', () => {
  it('nombra lo que falta sin importar mayúsculas ni emojis', () => {
    expect(missingColumns({ '📌 ESTADO': { type: 'status' }, Formato: { type: 'select' } })).toEqual(['Plataforma'])
    expect(missingColumns({})).toEqual(['Estado', 'Formato', 'Plataforma'])
  })
})

describe('parseNotionId', () => {
  const id = '3e595835-91a0-4a04-a7e1-188e836e5659'
  const hex = id.replaceAll('-', '')

  it('acepta el id con o sin guiones y lo deja con guiones', () => {
    expect(parseNotionId(id)).toBe(id)
    expect(parseNotionId(` ${hex.toUpperCase()} `)).toBe(id)
  })

  it.each([
    `https://www.notion.so/${hex}`,
    `https://www.notion.so/mi-espacio/Calendario-de-Contenidos-${hex}?v=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`,
    `notion.so/${hex}?v=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&pvs=4`,
    `https://equipo.notion.site/Calendario-${hex}`,
    `https://app.notion.com/p/${hex}`,
  ])('toma el id de la ruta y no el de la vista: %s', (url) => {
    expect(parseNotionId(url)).toBe(id)
  })

  it.each(['', 'calendario', 'https://www.notion.so/', `https://example.com/${hex}`, `https://notion.so.example.com/${hex}`, 'https://www.notion.so/abc123'])('rechaza %s', (value) => {
    expect(parseNotionId(value)).toBeNull()
  })
})

describe('contentTypeOf', () => {
  it.each([
    ['🎬 Reel', 'reel'], ['🎙️ Cápsula Alexis', 'reel'], ['🗂 Carrusel', 'carrusel'], ['📸 Stories', 'story'],
    ['📷 Post estático', 'imagen'], ['🎥 Video largo', 'video'],
  ])('%s → %s', (name, type) => expect(contentTypeOf(name)).toBe(type))

  it('un formato desconocido o vacío no tiene tipo', () => {
    expect(contentTypeOf('Podcast')).toBeNull()
    expect(contentTypeOf(null)).toBeNull()
  })
})

describe('networksOf', () => {
  it('Facebook + TikTok son dos redes y YouTube se ignora', () => {
    expect(networksOf(['📸 Instagram', '📘 Facebook + TikTok', '▶️ YouTube'])).toEqual(['instagram', 'facebook', 'tiktok'])
    expect(networksOf(['▶️ YouTube'])).toEqual([])
  })
})

describe('targetsFor', () => {
  const accounts = [
    { id: 'ig', network: 'instagram' as const, status: 'active' },
    { id: 'fb', network: 'facebook' as const, status: 'active' },
    { id: 'tt', network: 'tiktok' as const, status: 'active' },
  ]

  it('traduce el tipo al formato de cada red', () => {
    expect(targetsFor('carrusel', ['instagram', 'facebook', 'tiktok'], accounts)).toEqual([
      { social_account_id: 'ig', format: 'carousel', options: {}, media_ids: [] },
      { social_account_id: 'fb', format: 'post', options: {}, media_ids: [] },
      { social_account_id: 'tt', format: 'photo_carousel', options: {}, media_ids: [] },
    ])
  })

  it('omite la red que no admite el formato', () => {
    expect(targetsFor('story', ['instagram', 'tiktok'], accounts).map((t) => t.social_account_id)).toEqual(['ig'])
    expect(targetsFor('video', ['instagram', 'facebook'], accounts).map((t) => t.format)).toEqual(['video'])
  })

  it('solo cuentas de redes pedidas y activas', () => {
    expect(targetsFor('reel', ['instagram'], accounts).map((t) => t.social_account_id)).toEqual(['ig'])
    expect(targetsFor('reel', ['instagram'], [{ id: 'ig', network: 'instagram', status: 'needs_reconnect' }])).toEqual([])
  })

  it('sin tipo no hay destinos', () => {
    expect(targetsFor(null, ['instagram'], accounts)).toEqual([])
  })
})

describe('scheduledAtOf', () => {
  const tz = 'America/Mexico_City'

  it('solo fecha: 10:00 hora de la marca', () => {
    expect(scheduledAtOf({ start: '2026-11-05', timeZone: null }, tz)).toBe('2026-11-05T16:00:00.000Z')
  })

  it('fecha con hora y desfase: tal cual', () => {
    expect(scheduledAtOf({ start: '2026-11-05T15:30:00.000-05:00', timeZone: null }, tz)).toBe('2026-11-05T20:30:00.000Z')
  })

  it('fecha con hora sin desfase: en su zona, o en la de la marca', () => {
    expect(scheduledAtOf({ start: '2026-11-05T15:30:00.000', timeZone: 'America/Bogota' }, tz)).toBe('2026-11-05T20:30:00.000Z')
    expect(scheduledAtOf({ start: '2026-11-05T15:30:00.000', timeZone: null }, tz)).toBe('2026-11-05T21:30:00.000Z')
  })
})

describe('isUpcoming', () => {
  const tz = 'America/Mexico_City'
  it('compara por día en la zona de la marca', () => {
    expect(isUpcoming('2026-11-05T16:00:00.000Z', '2026-11-05', tz)).toBe(true)
    expect(isUpcoming('2026-11-06T16:00:00.000Z', '2026-11-05', tz)).toBe(true)
    expect(isUpcoming('2026-11-04T16:00:00.000Z', '2026-11-05', tz)).toBe(false)
    // 02:00 UTC del día 5 todavía es el 4 en México.
    expect(isUpcoming('2026-11-05T02:00:00.000Z', '2026-11-05', tz)).toBe(false)
  })
})

describe('isPublished', () => {
  it('reconoce el estado con o sin emoji', () => {
    expect(isPublished('📤 Publicado')).toBe(true)
    expect(isPublished('Publicado')).toBe(true)
    expect(isPublished('✅ Listo')).toBe(false)
    expect(isPublished(null)).toBe(false)
  })
})

describe('captionSections', () => {
  const para = (t: string) => block('paragraph', t)

  it('da primero el caption final y luego el de SEO, sin encabezados ajenos', () => {
    const [final, seo] = captionSections([
      block('heading_2', '📝 Caption IG (SEO)'), para('seo'),
      block('heading_2', '🎬 Guion'), para('guion'),
      block('heading_2', '✅ Caption final'), para('final'),
    ])
    expect(final.map((b) => b.id)).toEqual(['paragraph-final'])
    expect(seo.map((b) => b.id)).toEqual(['paragraph-seo'])
  })

  it('sin esas secciones no hay nada', () => {
    expect(captionSections([block('heading_2', 'Otra'), para('x')])).toEqual([[], []])
  })

  it('termina en cualquier encabezado o en un divisor', () => {
    expect(captionSections([block('heading_2', 'Caption final'), para('a'), block('heading_3', 'sub'), para('b'), block('heading_1', 'H1'), para('c')])[0].map((b) => b.id))
      .toEqual(['paragraph-a'])
    expect(captionSections([block('heading_2', 'Caption final'), para('a'), { id: 'd', type: 'divider', has_children: false }, para('notas')])[0].map((b) => b.id))
      .toEqual(['paragraph-a'])
  })

  it('un encabezado desplegable aporta sus hijos', () => {
    const heading = block('heading_2', 'Caption final', { has_children: true })
    expect(captionSections([heading])[0]).toEqual([heading])
  })
})

describe('blocksToText', () => {
  it('separa párrafos con línea en blanco y las listas con un salto', () => {
    expect(blocksToText([
      block('paragraph', 'Uno'), block('paragraph', ''), block('paragraph', 'Dos'),
      block('bulleted_list_item', 'a'), block('bulleted_list_item', 'b'),
      block('numbered_list_item', 'x'), block('numbered_list_item', 'y'),
      block('quote', 'cita'),
    ])).toBe('Uno\n\nDos\n\n• a\n• b\n\n1. x\n2. y\n\ncita')
  })

  it('ignora encabezados y bloques desconocidos, y usa callout y code', () => {
    expect(blocksToText([block('heading_3', 'no'), block('image'), block('callout', 'c'), block('code', '#a #b')])).toBe('c\n\n#a #b')
  })

  it('vacío si no hay texto', () => {
    expect(blocksToText([])).toBe('')
  })
})

describe('notionPageUrl', () => {
  it('quita los guiones', () => {
    expect(notionPageUrl('3e595835-91a0-4a04-a7e1-188e836e5659')).toBe('https://www.notion.so/3e59583591a04a04a7e1188e836e5659')
  })
})

describe('notionContext', () => {
  it('solo existe para publicaciones que vienen de Notion', () => {
    expect(notionContext({ title: 'x', notion_page_id: null })).toBeNull()
    expect(notionContext({ title: 'Pieza', notion_page_id: 'a-b' })).toEqual({ title: 'Pieza', url: 'https://www.notion.so/ab' })
  })
})
