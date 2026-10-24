import { z } from 'zod'

export const TIMEZONES = Intl.supportedValuesOf('timeZone')
const timezoneSet = new Set(TIMEZONES)

export const brandSchema = z.object({
  name: z.string().trim().min(1, 'Ponle nombre a la marca.').max(60, 'Máximo 60 caracteres.'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color inválido.'),
  timezone: z.string().refine((tz) => timezoneSet.has(tz), 'Zona horaria inválida.'),
})

export type BrandInput = z.infer<typeof brandSchema>

export function parseBrandForm(formData: FormData) {
  return brandSchema.safeParse({
    name: formData.get('name'),
    color: formData.get('color'),
    timezone: formData.get('timezone'),
  })
}
