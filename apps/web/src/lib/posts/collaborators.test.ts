import { describe, expect, it } from 'vitest'
import { topCollaborators } from './collaborators'

const row = (post: string, collaborators: unknown) => ({ post_id: post, options: { instagram: { collaborators } } })

describe('topCollaborators', () => {
  it('ordena por cuántas publicaciones lo usan, contando cada publicación una vez', () => {
    const rows = [row('p1', ['freepi']), row('p1', ['freepi']), row('p2', ['freeleads']), row('p3', ['freeleads', 'freepi']), row('p4', ['freeleads'])]
    expect(topCollaborators(rows)).toEqual(['freeleads', 'freepi'])
  })
  it('en empate gana el más reciente y corta en el límite', () => {
    const rows = [row('p1', ['c']), row('p2', ['b']), row('p3', ['a'])]
    expect(topCollaborators(rows, 2)).toEqual(['c', 'b'])
  })
  it('ignora opciones vacías o inválidas', () => {
    expect(topCollaborators([{ post_id: 'p1', options: null }, row('p2', 'freepi'), row('p3', ['mal usuario'])])).toEqual([])
  })
})
