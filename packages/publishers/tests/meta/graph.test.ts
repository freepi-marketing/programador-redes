import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient, GraphError } from '../../src/meta/graph'
import { server, useMsw } from '../msw'

useMsw()
const client = createGraphClient({ version: 'v23.0' })

describe('createGraphClient', () => {
  it('hace GET con los parámetros y devuelve el JSON', async () => {
    server.use(
      http.get('https://graph.facebook.com/v23.0/me', ({ request }) => {
        const params = new URL(request.url).searchParams
        return HttpResponse.json({ id: '1', fields: params.get('fields'), token: params.get('access_token') })
      }),
    )
    const res = await client.get<{ id: string; fields: string; token: string }>('/me', {
      access_token: 'T', fields: 'id,name', skip: undefined,
    })
    expect(res).toEqual({ id: '1', fields: 'id,name', token: 'T' })
  })

  it('convierte el error de Graph en GraphError con code y subcode', async () => {
    server.use(
      http.get('https://graph.facebook.com/v23.0/me', () =>
        HttpResponse.json(
          { error: { message: 'Error validating access token', type: 'OAuthException', code: 190, error_subcode: 463 } },
          { status: 400 },
        ),
      ),
    )
    const err = await client.get('me', { access_token: 'T' }).catch((e) => e)
    expect(err).toBeInstanceOf(GraphError)
    expect(err).toMatchObject({ status: 400, code: 190, subcode: 463, message: 'Error validating access token' })
  })

  it('tolera respuestas que no son JSON', async () => {
    server.use(http.get('https://graph.facebook.com/v23.0/me', () => new HttpResponse('Bad Gateway', { status: 502 })))
    const err = (await client.get('me', {}).catch((e) => e)) as GraphError
    expect(err).toBeInstanceOf(GraphError)
    expect(err.status).toBe(502)
  })
})
