import { z } from 'zod'
import { AD_OBJECTIVES, AD_STATUSES, ACTIVITY_KINDS, CAMPAIGN_STATUSES, RECURRENCES } from './constants'

const optionalId = z.union([z.literal(''), z.uuid()]).transform((v) => v || null)
const optionalColor = z.union([z.literal(''), z.string().regex(/^#[0-9A-Fa-f]{6}$/)]).transform((v) => v || null)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida.')
const optionalDay = z.union([z.literal(''), day]).transform((v) => v || null)
const time = z.string().regex(/^\d{2}:\d{2}$/, 'Hora inválida.')
const notes = z.string().max(20000, 'Las notas son demasiado largas.')

export const checklistSchema = z
  .array(
    z.object({
      text: z.string().trim().min(1).max(300, 'Un pendiente es demasiado largo.'),
      done: z.boolean(),
      assignee: z.union([z.literal(''), z.email()]).nullable().transform((v) => v || null),
    }),
  )
  .max(100, 'Máximo 100 pendientes.')

export const activitySchema = z
  .object({
    id: optionalId,
    kind: z.enum(ACTIVITY_KINDS),
    title: z.string().trim().min(1, 'Ponle un título.').max(120, 'Máximo 120 caracteres.'),
    date: day,
    allDay: z.boolean(),
    startTime: time,
    endTime: z.union([z.literal(''), time]),
    recurrence: z.enum(RECURRENCES),
    recurrenceUntil: optionalDay,
    brandId: optionalId,
    campaignId: optionalId,
    location: z.string().trim().max(500, 'El lugar es demasiado largo.'),
    color: optionalColor,
    assignees: z.array(z.email()).max(20),
    notes,
    checklist: checklistSchema,
  })
  .refine((v) => !v.campaignId || v.brandId, { message: 'Elige la marca de la campaña.', path: ['campaignId'] })
  .refine((v) => !v.recurrenceUntil || v.recurrenceUntil >= v.date, { message: 'La repetición termina antes de empezar.', path: ['recurrenceUntil'] })

const money = z.string().trim().regex(/^\d+(\.\d{1,2})?$/, 'Escribe un monto válido, por ejemplo 3000.')

export const campaignSchema = z
  .object({
    id: optionalId,
    brandId: z.uuid('Elige una marca.'),
    name: z.string().trim().min(1, 'Ponle nombre a la campaña.').max(80, 'Máximo 80 caracteres.'),
    objective: z.string().trim().max(500, 'El objetivo es demasiado largo.'),
    startsOn: day,
    endsOn: day,
    budget: z.union([z.literal(''), money]).transform((v) => (v === '' ? null : Number(v))),
    status: z.enum(CAMPAIGN_STATUSES),
    color: optionalColor,
    notes,
    checklist: checklistSchema,
  })
  .refine((v) => v.endsOn >= v.startsOn, { message: 'La campaña termina antes de empezar.', path: ['endsOn'] })

export const adSchema = z
  .object({
    id: optionalId,
    brandId: z.uuid('Elige una marca.'),
    campaignId: optionalId,
    name: z.string().trim().min(1, 'Ponle nombre al anuncio.').max(120, 'Máximo 120 caracteres.'),
    objective: z.enum(AD_OBJECTIVES),
    budgetType: z.enum(['daily', 'total']),
    budget: money.transform(Number),
    startsOn: day,
    endsOn: optionalDay,
    status: z.enum(AD_STATUSES),
    adsManagerUrl: z.union([z.literal(''), z.string().trim().regex(/^https:\/\/\S+$/, 'El enlace debe empezar con https://')]),
    adAccountId: optionalId,
    metaCampaignId: z.union([z.literal(''), z.string().regex(/^\d+$/, 'Campaña de Meta inválida.')]).transform((v) => v || null),
    metaCampaignName: z.string().trim().max(200).transform((v) => v || null),
    notes,
    checklist: checklistSchema,
  })
  .refine((v) => !v.endsOn || v.endsOn >= v.startsOn, { message: 'El anuncio termina antes de empezar.', path: ['endsOn'] })
  .refine((v) => !v.metaCampaignId || v.adAccountId, { message: 'Elige la cuenta publicitaria.', path: ['metaCampaignId'] })

export type ActivityInput = z.input<typeof activitySchema>
export type CampaignInput = z.input<typeof campaignSchema>
export type AdInput = z.input<typeof adSchema>
export type ChecklistInput = z.input<typeof checklistSchema>
