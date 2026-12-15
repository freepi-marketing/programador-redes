import { describe, expect, it } from 'vitest'
import { buildCleanEmailHtml, normalizeRawEmailHtml } from './html'

describe('brevo html builder', () => {
  it('renders escaped clean text with bold, links, CTA button and unsubscribe', () => {
    const html = buildCleanEmailHtml({
      brandName: 'Freepi',
      brandColor: '#e11d48',
      heading: 'Hola <mundo>',
      bodyText: 'Texto **importante** con [enlace](https://freepi.io/test).\n\nSegundo párrafo.',
      ctaLabel: 'Ver más',
      ctaUrl: 'https://freepi.io/ver',
      footerNote: 'Freepi CDMX',
    })
    expect(html).toContain('Hola &lt;mundo&gt;')
    expect(html).toContain('<strong>importante</strong>')
    expect(html).toContain('href="https://freepi.io/test"')
    expect(html).toContain('href="https://freepi.io/ver"')
    expect(html).toContain('{{ unsubscribe }}')
    expect(html).toContain('Freepi CDMX')
  })

  it('wraps HTML fragments and preserves full HTML documents', () => {
    expect(normalizeRawEmailHtml('<p>Hola</p>')).toContain('<!doctype html>')
    const full = '<html><body><p>Full</p></body></html>'
    expect(normalizeRawEmailHtml(full)).toBe(full)
  })
})
