import { describe, expect, it } from 'vitest'
import { buildBrief, cleanOptions, type CaptionBrief } from './caption-ai'

const base: CaptionBrief = {
  brand: 'Freeleads', voiceGuide: 'minúsculas', mode: 'new', contentType: 'Reel', networks: ['Instagram'],
  topic: '', caption: '', notionTitle: null, notionText: '',
}

describe('buildBrief', () => {
  it('desde cero: incluye tema, Notion y la tarea de escribir', () => {
    const brief = buildBrief({ ...base, topic: 'la dueña insustituible', notionTitle: 'R5', notionText: 'guion del reel' })
    expect(brief).toContain('Tipo de publicación: Reel')
    expect(brief).toContain('la dueña insustituible')
    expect(brief).toContain('Título de la pieza en Notion: R5')
    expect(brief).toContain('guion del reel')
    expect(brief).toContain('desde cero')
  })

  it('mejorar: manda el texto y pide conservar la idea', () => {
    const brief = buildBrief({ ...base, mode: 'improve', caption: 'mi texto' })
    expect(brief).toContain('mi texto')
    expect(brief).toContain('Conserva la idea')
    expect(brief).not.toContain('desde cero')
  })

  it('sin redes elegidas escribe para Instagram', () => {
    expect(buildBrief({ ...base, networks: [] })).toContain('Escríbelo para Instagram')
  })

  it('recorta un Notion muy largo', () => {
    expect(buildBrief({ ...base, notionText: 'a'.repeat(20_000) }).length).toBeLessThan(9000)
  })
})

describe('cleanOptions', () => {
  it('quita vacíos y repetidos y deja tres', () => {
    expect(cleanOptions([' uno ', '', 'uno', 'dos', 3, 'tres', 'cuatro'])).toEqual(['uno', 'dos', 'tres'])
  })
  it('lo que no es lista queda vacío', () => {
    expect(cleanOptions(null)).toEqual([])
  })
})
