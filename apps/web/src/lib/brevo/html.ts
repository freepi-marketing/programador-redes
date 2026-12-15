export interface CleanEmailInput {
  brandName: string
  brandColor?: string | null
  heading?: string | null
  bodyText: string
  ctaLabel?: string | null
  ctaUrl?: string | null
  footerNote?: string | null
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function safeColor(color?: string | null): string {
  if (color && /^#[0-9a-fA-F]{6}$/.test(color.trim())) return color.trim()
  return '#111827'
}

function safeHttpUrl(url?: string | null): string | null {
  if (!url?.trim()) return null
  try {
    const parsed = new URL(url.trim())
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString()
  } catch {
    return null
  }
  return null
}

/** Convierte texto plano con negritas (**texto**) y enlaces ([texto](https://...)) a HTML seguro. */
function renderInline(line: string): string {
  let out = escapeHtml(line)
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, href: string) => {
    const clean = safeHttpUrl(href.replaceAll('&amp;', '&'))
    if (!clean) return label
    return `<a href="${escapeHtml(clean)}" style="color:#2563eb;text-decoration:underline;">${label}</a>`
  })
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  return out
}

export function buildCleanEmailHtml(input: CleanEmailInput): string {
  const accent = safeColor(input.brandColor)
  const brand = escapeHtml(input.brandName.trim() || 'Freepi')
  const heading = input.heading?.trim() ? escapeHtml(input.heading.trim()) : null
  const paragraphs = input.bodyText
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .filter((p) => p.trim().length > 0)
    .map((p) => {
      const inner = p
        .split('\n')
        .map((line) => renderInline(line))
        .join('<br />')
      return `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#1f2937;">${inner}</p>`
    })
    .join('\n')

  const ctaUrl = safeHttpUrl(input.ctaUrl)
  const ctaLabel = input.ctaLabel?.trim()
  const ctaHtml =
    ctaUrl && ctaLabel
      ? `<div style="margin:28px 0 8px;">
          <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 24px;border-radius:8px;">${escapeHtml(ctaLabel)}</a>
        </div>`
      : ''

  const footerNote = input.footerNote?.trim()
    ? `<p style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#6b7280;">${escapeHtml(input.footerNote.trim())}</p>`
    : ''

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
</head>
<body style="margin:0;padding:0;background:#f5f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f6f8;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
          <tr>
            <td style="height:4px;background:${accent};font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:28px 32px 24px;">
              <p style="margin:0 0 20px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${accent};">${brand}</p>
              ${heading ? `<h1 style="margin:0 0 20px;font-size:24px;line-height:1.25;color:#111827;">${heading}</h1>` : ''}
              ${paragraphs || '<p style="margin:0;font-size:16px;line-height:1.6;color:#6b7280;">Escribe el contenido de tu correo…</p>'}
              ${ctaHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background:#f9fafb;border-top:1px solid #e5e7eb;">
              ${footerNote}
              <p style="margin:0;font-size:12px;line-height:1.5;color:#9ca3af;">
                Si ya no deseas recibir estos correos, puedes <a href="{{ unsubscribe }}" style="color:#6b7280;text-decoration:underline;">darte de baja aquí</a>.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

/** Asegura que HTML pegado directamente sea un documento HTML válido para Brevo. */
export function normalizeRawEmailHtml(rawHtml: string): string {
  const trimmed = rawHtml.trim()
  if (/<html[\s>]/i.test(trimmed)) return trimmed
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
</head>
<body style="margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;line-height:1.6;">
${trimmed}
</body>
</html>`
}
