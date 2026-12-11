import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import { commission, pautaBalance, type Pauta } from './calc'

const PAGE_W = 792
const PAGE_H = 612
const MARGIN_X = 76
const CONTENT_W = PAGE_W - MARGIN_X * 2 // 640 pt
const BANNER_RATIO = 163 / 1024
const BANNER_H = CONTENT_W * BANNER_RATIO // ~101.88 pt
const HEADER_TOP = 26
const FOOTER_BOTTOM = 12
const SAFE_BOTTOM = FOOTER_BOTTOM + BANNER_H + 22

const RED = rgb(0.65, 0.19, 0.16) // #A63028
const RED_DARK = rgb(0.55, 0.14, 0.11) // #8C241C
const HEADER_BG = rgb(0.18, 0.067, 0.047) // #2E110C
const ROW_ALT = rgb(0.955, 0.955, 0.955)
const ROW_LINE = rgb(0.89, 0.89, 0.89)
const WHITE = rgb(1, 1, 1)
const INK = rgb(0.08, 0.08, 0.08)

const shortDay = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—')

const moneyFmt = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

function formatMoney(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '—'
  return moneyFmt.format(value)
}

function formatSignedMoney(value: number): string {
  if (value > 0) return `+${moneyFmt.format(value)}`
  if (value < 0) return `-${moneyFmt.format(Math.abs(value))}`
  return moneyFmt.format(0)
}

/** WinAnsi solo admite caracteres Latin-1 básicos; limpia emojis o símbolos raros para que pdf-lib nunca falle. */
function safeText(input: string): string {
  return input
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim()
}

function fitText(text: string, font: PDFFont, size: number, maxWidth: number): string {
  const clean = safeText(text)
  if (!clean || font.widthOfTextAtSize(clean, size) <= maxWidth) return clean
  let cut = clean
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, size) > maxWidth) {
    cut = cut.slice(0, -1)
  }
  return `${cut.trimEnd()}...`
}

function drawCentered(page: PDFPage, text: string, x: number, width: number, y: number, font: PDFFont, size: number, color = INK) {
  const fitted = fitText(text, font, size, width - 6)
  if (!fitted) return
  const tw = font.widthOfTextAtSize(fitted, size)
  page.drawText(fitted, { x: x + (width - tw) / 2, y, size, font, color })
}

async function readAsset(filename: string): Promise<Uint8Array | null> {
  const candidates = [
    path.join(process.cwd(), 'public', 'reporte', filename),
    path.join(process.cwd(), 'apps', 'web', 'public', 'reporte', filename),
  ]
  for (const file of candidates) {
    try {
      return new Uint8Array(await readFile(file))
    } catch {
      // Prueba la siguiente ruta (dev vs standalone Docker).
    }
  }
  return null
}

interface Column {
  label: string
  width: number
}

const CLIENT_COLS: Column[] = [
  { label: 'CAMPAÑA', width: 104 },
  { label: 'CLIENTE', width: 104 },
  { label: 'FECHA DE INICIO', width: 64 },
  { label: 'FECHA DE FINALIZACIÓN', width: 82 },
  { label: 'PRECIO DEL SERVICIO', width: 78 },
  { label: 'COSTO DE LA CAMPAÑA', width: 82 },
  { label: 'COMISIÓN', width: 64 },
  { label: 'SALDO', width: 62 },
]

const INTERNAL_COLS: Column[] = [
  { label: 'CAMPAÑA', width: 196 },
  { label: 'ÁREA INTERNA', width: 160 },
  { label: 'FECHA DE INICIO', width: 92 },
  { label: 'FECHA DE FINALIZACIÓN', width: 96 },
  { label: 'COSTO DE LA CAMPAÑA', width: 96 },
]

export interface QuarterlyPdfInput {
  from: string
  to: string
  rows: Pauta[]
  title?: string
}

/** Genera el PDF oficial "Reporte Trimestral de Campañas" en tamaño Carta horizontal. */
export async function buildQuarterlyReportPdf({ from, to, rows, title = 'REPORTE TRIMESTRAL DE CAMPAÑAS' }: QuarterlyPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(safeText(title))
  doc.setAuthor('Freepi Planner')

  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)

  const [headerBytes, footerBytes] = await Promise.all([readAsset('header.png'), readAsset('footer.png')])
  const headerImg: PDFImage | null = headerBytes ? await doc.embedPng(headerBytes) : null
  const footerImg: PDFImage | null = footerBytes ? await doc.embedPng(footerBytes) : null

  const newPage = (): { page: PDFPage; y: number } => {
    const page = doc.addPage([PAGE_W, PAGE_H])
    if (headerImg) {
      page.drawImage(headerImg, { x: MARGIN_X, y: PAGE_H - HEADER_TOP - BANNER_H, width: CONTENT_W, height: BANNER_H })
    }
    if (footerImg) {
      page.drawImage(footerImg, { x: MARGIN_X, y: FOOTER_BOTTOM, width: CONTENT_W, height: BANNER_H })
    }
    return { page, y: PAGE_H - HEADER_TOP - BANNER_H - 22 }
  }

  let { page, y } = newPage()

  // Título y rango de fechas.
  page.drawText(safeText(title), { x: MARGIN_X, y, size: 15, font: bold, color: INK })
  y -= 20

  const fromStr = shortDay(from)
  const toStr = shortDay(to)
  const dateSize = 8
  const rightX = MARGIN_X + CONTENT_W
  const toValW = font.widthOfTextAtSize(toStr, dateSize)
  const toLblW = bold.widthOfTextAtSize('HASTA:  ', dateSize)
  const fromValW = font.widthOfTextAtSize(fromStr, dateSize)
  const fromLblW = bold.widthOfTextAtSize('DE:  ', dateSize)
  const gap = 24
  let dx = rightX - (fromLblW + fromValW + gap + toLblW + toValW)
  page.drawText('DE:  ', { x: dx, y, size: dateSize, font: bold, color: INK })
  dx += fromLblW
  page.drawText(fromStr, { x: dx, y, size: dateSize, font, color: INK })
  dx += fromValW + gap
  page.drawText('HASTA:  ', { x: dx, y, size: dateSize, font: bold, color: INK })
  dx += toLblW
  page.drawText(toStr, { x: dx, y, size: dateSize, font, color: INK })

  y -= 18

  const drawSection = (
    sectionTitle: string,
    cols: Column[],
    dataRows: string[][],
    totals: { label: string; value: string; colIndex: number }[],
  ) => {
    const titleH = 14
    const headH = 15
    const rowH = 16
    const minBodyH = 52
    const headFontSize = cols.length > 6 ? 5.8 : 6.4

    const drawHeader = (target: PDFPage, topY: number) => {
      // Banda del título de sección.
      target.drawRectangle({ x: MARGIN_X, y: topY - titleH, width: CONTENT_W, height: titleH, color: WHITE })
      drawCentered(target, sectionTitle, MARGIN_X, CONTENT_W, topY - titleH + 4, bold, 7.2, INK)
      // Barra oscura de columnas.
      const headBottom = topY - titleH - headH
      target.drawRectangle({ x: MARGIN_X, y: headBottom, width: CONTENT_W, height: headH, color: HEADER_BG })
      let cx = MARGIN_X
      for (const col of cols) {
        drawCentered(target, col.label, cx, col.width, headBottom + 4.8, bold, headFontSize, WHITE)
        cx += col.width
      }
      return headBottom
    }

    // Si no cabe ni el encabezado + una fila, abrir página nueva.
    if (y - (titleH + headH + minBodyH + 14 * totals.length + 14) < SAFE_BOTTOM) {
      ;({ page, y } = newPage())
    }

    let boxTop = y
    let curY = drawHeader(page, boxTop)

    if (dataRows.length === 0) {
      const boxBottom = curY - minBodyH
      page.drawRectangle({ x: MARGIN_X, y: boxBottom, width: CONTENT_W, height: minBodyH, color: WHITE })
      drawCentered(page, 'N/A', MARGIN_X, CONTENT_W, boxBottom + (minBodyH - 18) / 2, font, 22, INK)
      page.drawRectangle({ x: MARGIN_X, y: boxBottom, width: CONTENT_W, height: boxTop - boxBottom, borderColor: RED, borderWidth: 1.25 })
      curY = boxBottom
    } else {
      let rowsDrawnOnPage = 0
      for (let i = 0; i < dataRows.length; i++) {
        if (curY - rowH < SAFE_BOTTOM + 14 * totals.length + 10) {
          // Cierra borde en la página actual y continúa en la siguiente.
          page.drawRectangle({ x: MARGIN_X, y: curY, width: CONTENT_W, height: boxTop - curY, borderColor: RED, borderWidth: 1.25 })
          ;({ page, y } = newPage())
          boxTop = y
          curY = drawHeader(page, boxTop)
          rowsDrawnOnPage = 0
        }
        const rowBottom = curY - rowH
        if (rowsDrawnOnPage % 2 === 1) {
          page.drawRectangle({ x: MARGIN_X, y: rowBottom, width: CONTENT_W, height: rowH, color: ROW_ALT })
        }
        page.drawLine({ start: { x: MARGIN_X, y: rowBottom }, end: { x: MARGIN_X + CONTENT_W, y: rowBottom }, thickness: 0.4, color: ROW_LINE })
        let cx = MARGIN_X
        const row = dataRows[i]!
        for (let c = 0; c < cols.length; c++) {
          drawCentered(page, row[c] ?? '', cx, cols[c]!.width, rowBottom + 5, font, 7, INK)
          cx += cols[c]!.width
        }
        curY = rowBottom
        rowsDrawnOnPage++
      }
      // Si hubo pocas filas, mantiene una altura mínima limpia igual a la plantilla.
      const usedBody = boxTop - titleH - headH - curY
      if (usedBody < minBodyH) {
        curY = boxTop - titleH - headH - minBodyH
      }
      page.drawRectangle({ x: MARGIN_X, y: curY, width: CONTENT_W, height: boxTop - curY, borderColor: RED, borderWidth: 1.25 })
    }

    // Totales debajo del cuadro rojo, alineados a su columna correspondiente.
    let totalY = curY - 14
    for (const item of totals) {
      let colX = MARGIN_X
      for (let i = 0; i < item.colIndex; i++) colX += cols[i]!.width
      const colW = cols[item.colIndex]!.width
      const labelW = bold.widthOfTextAtSize(item.label, 7.2)
      page.drawText(item.label, { x: colX - labelW - 12, y: totalY, size: 7.2, font: bold, color: RED_DARK })
      drawCentered(page, item.value, colX, colW, totalY, bold, 8, INK)
      totalY -= 13
    }

    y = totalY - 14
  }

  const clients = rows.filter((p) => !p.internal)
  const internal = rows.filter((p) => p.internal)
  const totalCommission = clients.reduce((sum, p) => sum + (commission(p) ?? 0), 0)
  const totalBalance = clients.reduce((sum, p) => sum + pautaBalance(p), 0)
  const totalInternal = internal.reduce((sum, p) => sum + (p.cost ?? 0), 0)

  drawSection(
    'CAMPAÑAS PARA CLIENTES',
    CLIENT_COLS,
    clients.map((p) => [
      p.name,
      p.client,
      shortDay(p.startsOn),
      shortDay(p.endsOn),
      formatMoney(p.price),
      formatMoney(p.cost),
      formatMoney(commission(p)),
      p.budget === null || p.cost === null ? '—' : formatSignedMoney(pautaBalance(p)),
    ]),
    [
      { label: 'TOTAL DE COMISIONES', value: formatMoney(totalCommission), colIndex: 6 },
      { label: 'SALDO A FAVOR DEL PERIODO', value: formatSignedMoney(totalBalance), colIndex: 7 },
    ],
  )

  drawSection(
    'CAMPAÑAS INTERNAS',
    INTERNAL_COLS,
    internal.map((p) => [
      p.name,
      p.client,
      shortDay(p.startsOn),
      shortDay(p.endsOn),
      formatMoney(p.cost),
    ]),
    [{ label: 'TOTAL COSTO CAMPAÑAS INTERNAS', value: formatMoney(totalInternal), colIndex: 4 }],
  )

  return doc.save()
}
