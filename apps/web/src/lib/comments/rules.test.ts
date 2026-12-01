import { describe, expect, it } from 'vitest'
import { autoStateLabel, parseWordList, ruleErrorMessage, ruleInput, shortestLimit, testResultText } from './rules'

describe('parseWordList', () => {
  it('separa por comas y renglones, sin vacíos ni repetidos', () => {
    expect(parseWordList('precio, Precio\n cuánto cuesta ,, \ninfo')).toEqual(['precio', 'cuánto cuesta', 'info'])
  })
})

describe('shortestLimit', () => {
  it('usa las redes elegidas, o las de la marca, o Instagram', () => {
    expect(shortestLimit(['facebook'], ['tiktok'])).toBe(8000)
    expect(shortestLimit(null, ['instagram', 'tiktok'])).toBe(150)
    expect(shortestLimit(null, [])).toBe(2200)
  })
})

describe('ruleInput', () => {
  const form = (entries: [string, string][]) => { const f = new FormData(); for (const [k, v] of entries) f.append(k, v); return f }
  it('lee el formulario del editor', () => {
    const parsed = ruleInput(form([
      ['name', ' Precio '], ['keywords', 'precio, cuánto cuesta'], ['reply', 'Hola {nombre}'], ['reply', ''], ['reply', 'Te escribimos'],
      ['network', 'instagram'], ['origin', 'anuncios'], ['post_key', 'acc|p1'], ['max_length', '80'],
    ]))
    expect(parsed).toEqual({ ok: true, value: { name: 'Precio', keywords: ['precio', 'cuánto cuesta'], replies: ['Hola {nombre}', 'Te escribimos'], networks: ['instagram'], origin: 'anuncios', post_keys: ['acc|p1'], max_length: 80 } })
  })
  it('sin redes ni publicaciones es "todas"; sin largo es sin límite', () => {
    const parsed = ruleInput(form([['name', 'x'], ['keywords', 'info'], ['reply', 'Hola'], ['origin', 'todos'], ['max_length', '']]))
    expect(parsed).toMatchObject({ ok: true, value: { networks: null, post_keys: null, max_length: null } })
  })
  it('explica lo que falta', () => {
    expect(ruleInput(form([['name', ''], ['keywords', 'info'], ['reply', 'Hola']]))).toEqual({ ok: false, error: 'Ponle nombre a la regla.' })
    expect(ruleInput(form([['name', 'x'], ['keywords', ''], ['reply', 'Hola']]))).toEqual({ ok: false, error: 'Agrega al menos una palabra clave.' })
    expect(ruleInput(form([['name', 'x'], ['keywords', 'info'], ['reply', ' ']]))).toEqual({ ok: false, error: 'Escribe al menos una respuesta.' })
  })
})

describe('ruleErrorMessage', () => {
  it('traduce los errores de la base', () => {
    expect(ruleErrorMessage('rule_reply_too_long:150')).toBe('Una respuesta pasa de 150 caracteres, el límite de la red más corta de esta regla.')
    expect(ruleErrorMessage('rule_no_keywords')).toBe('Las palabras clave deben tener letras o números.')
    expect(ruleErrorMessage('otro')).toBe('No se pudo guardar la regla.')
  })
})

describe('autoStateLabel', () => {
  it('dice qué pasa con la respuesta automática', () => {
    expect(autoStateLabel({ state: 'sent', ruleName: 'Precio', error: null })).toEqual({ tone: 'success', text: 'Respondido · automático (Precio)' })
    expect(autoStateLabel({ state: 'queued', ruleName: null, error: null })).toEqual({ tone: 'info', text: 'Respuesta automática en camino' })
    expect(autoStateLabel({ state: 'sending', ruleName: null, error: null })).toEqual({ tone: 'info', text: 'Respuesta automática en camino' })
    expect(autoStateLabel({ state: 'failed', ruleName: 'x', error: 'La red rechazó' })).toEqual({ tone: 'danger', text: 'La respuesta automática falló: La red rechazó' })
    expect(autoStateLabel({ state: 'verify', ruleName: 'x', error: null })).toEqual({ tone: 'active', text: 'Revisa en la red si salió la respuesta automática' })
    expect(autoStateLabel({ state: 'cancelled', ruleName: 'x', error: 'La regla está pausada.' })).toEqual({ tone: 'neutral', text: 'Respuesta automática cancelada: La regla está pausada.' })
    expect(autoStateLabel({ state: null, ruleName: null, error: null })).toBeNull()
  })
})

describe('testResultText', () => {
  it('explica el resultado de la caja de prueba', () => {
    expect(testResultText({ reason: 'match', ruleName: 'Precio', ruleEnabled: true, brandEnabled: true })).toBe('Respondería la regla "Precio".')
    expect(testResultText({ reason: 'match', ruleName: 'Precio', ruleEnabled: false, brandEnabled: false })).toBe('Respondería la regla "Precio" (hoy no sale: la regla está pausada y las respuestas automáticas de la marca están apagadas).')
    expect(testResultText({ reason: 'blocked:estafa', ruleName: null, ruleEnabled: false, brandEnabled: true })).toBe('No se responde: trae "estafa", una palabra que bloquea.')
    expect(testResultText({ reason: 'no_match', ruleName: null, ruleEnabled: false, brandEnabled: true })).toBe('Ninguna regla aplica: llegaría a la Bandeja como siempre.')
  })
})
