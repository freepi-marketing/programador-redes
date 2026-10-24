import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient } from '../../src/meta/graph'
import { discoverMetaAccounts } from '../../src/meta/accounts'
import { server, useMsw } from '../msw'

useMsw()

const page1 = {
  data: [
    {
      id: '111', name: 'Freeleads', access_token: 'PAGE_TOKEN_111',
      picture: { data: { url: 'https://cdn/p111.jpg' } },
      instagram_business_account: { id: '17841400000000001', username: 'freeleads.mx', profile_picture_url: 'https://cdn/ig1.jpg' },
    },
  ],
  paging: { cursors: { before: 'a', after: 'b' }, next: 'https://graph.facebook.com/v23.0/me/accounts?after=b' },
}
const page2 = {
  data: [{ id: '222', name: 'SEAL', access_token: 'PAGE_TOKEN_222', picture: { data: { url: 'https://cdn/p222.jpg' } } }],
  paging: { cursors: { before: 'b', after: 'c' } },
}

describe('discoverMetaAccounts', () => {
  it('lista páginas con su IG vinculado y sigue la paginación', async () => {
    server.use(
      http.get('https://graph.facebook.com/v23.0/me/accounts', ({ request }) => {
        const p = new URL(request.url).searchParams
        expect(p.get('access_token')).toBe('USER_TOKEN')
        return HttpResponse.json(p.get('after') === 'b' ? page2 : page1)
      }),
    )
    const pages = await discoverMetaAccounts(createGraphClient({ version: 'v23.0' }), 'USER_TOKEN')
    expect(pages).toEqual([
      {
        id: '111', name: 'Freeleads', pictureUrl: 'https://cdn/p111.jpg', pageToken: 'PAGE_TOKEN_111',
        instagram: { id: '17841400000000001', username: 'freeleads.mx', pictureUrl: 'https://cdn/ig1.jpg' },
      },
      { id: '222', name: 'SEAL', pictureUrl: 'https://cdn/p222.jpg', pageToken: 'PAGE_TOKEN_222', instagram: null },
    ])
  })
})
