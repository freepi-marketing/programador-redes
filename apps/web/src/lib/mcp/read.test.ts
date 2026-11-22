import { describe, expect, it } from 'vitest'
import { indexByLink, permalinkKey } from './read'

describe('permalinkKey', () => {
  it('normaliza el enlace para emparejar destino y estadística', () => {
    expect(permalinkKey('https://www.facebook.com/reel/3905393409614638/')).toBe('www.facebook.com/reel/3905393409614638')
    expect(permalinkKey('https://facebook.com/reel/3905393409614638?s=1#x')).toBe('facebook.com/reel/3905393409614638')
    expect(permalinkKey(null)).toBeNull()
    expect(permalinkKey('no es url')).toBeNull()
  })

  it('conserva los parámetros que identifican la publicación', () => {
    expect(permalinkKey('https://www.facebook.com/watch/?v=123&ref=share')).toBe('www.facebook.com/watch?v=123')
    expect(permalinkKey('https://www.facebook.com/watch?v=123')).not.toBe(permalinkKey('https://www.facebook.com/watch?v=456'))
    expect(permalinkKey('https://www.facebook.com/permalink.php?story_fbid=9&id=7')).toBe('www.facebook.com/permalink.php?id=7&story_fbid=9')
    expect(permalinkKey('https://www.facebook.com/permalink.php?id=7&story_fbid=9')).toBe('www.facebook.com/permalink.php?id=7&story_fbid=9')
  })
})

describe('indexByLink', () => {
  const stat = (account: string, permalink: string | null, views: number) => ({ social_account_id: account, permalink, views, reach: null, likes: null, comments: null, shares: null, saves: null })

  it('indexa por cuenta y enlace normalizado', () => {
    const a = stat('a1', 'https://www.facebook.com/reel/9/', 1)
    const index = indexByLink([a, stat('a1', null, 2)])
    expect(index.get('a1:www.facebook.com/reel/9')).toBe(a)
    expect(index.size).toBe(1)
  })

  it('descarta un enlace que coincide con dos estadísticas distintas', () => {
    const index = indexByLink([stat('a1', 'https://www.facebook.com/reel/9', 1), stat('a1', 'https://www.facebook.com/reel/9/', 2), stat('a2', 'https://www.facebook.com/reel/9', 3)])
    expect(index.has('a1:www.facebook.com/reel/9')).toBe(false)
    expect(index.get('a2:www.facebook.com/reel/9')?.views).toBe(3)
  })
})
