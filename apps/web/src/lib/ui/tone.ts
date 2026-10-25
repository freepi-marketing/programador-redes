/** Acentos del DESIGN.md: siempre fondo suave + texto del mismo matiz, nunca relleno sólido. */
export type Tone = 'primary' | 'active' | 'info' | 'success' | 'danger' | 'neutral'

export const TONE_CLASS: Record<Tone, string> = {
  primary: 'bg-primary-soft text-primary-text',
  active: 'bg-active-soft text-active-text',
  info: 'bg-info-soft text-info-text',
  success: 'bg-success-soft text-success-text',
  danger: 'bg-danger-soft text-danger-text',
  neutral: 'bg-line text-fg-2',
}
