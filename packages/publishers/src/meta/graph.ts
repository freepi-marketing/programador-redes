export const DEFAULT_GRAPH_VERSION = 'v23.0'

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
    readonly subcode?: number,
    readonly raw?: unknown,
  ) {
    super(message)
    this.name = 'GraphError'
  }
}

export type GraphParams = Record<string, string | number | undefined>

export interface GraphClientOptions {
  version?: string
  fetch?: typeof fetch
}

export function createGraphClient(opts: GraphClientOptions = {}) {
  const version = opts.version ?? DEFAULT_GRAPH_VERSION
  // Resolver el fetch global en cada llamada (no al crear el cliente) para que
  // interceptores como MSW, instalados después, también apliquen.
  const doFetch: typeof fetch = opts.fetch ?? ((input, init) => fetch(input, init))

  return {
    version,
    async get<T>(path: string, params: GraphParams): Promise<T> {
      const url = new URL(`https://graph.facebook.com/${version}/${path.replace(/^\//, '')}`)
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) url.searchParams.set(key, String(value))
      }
      const res = await doFetch(url)
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string; code?: number; error_subcode?: number }
      }
      if (!res.ok || body.error) {
        throw new GraphError(body.error?.message ?? `HTTP ${res.status}`, res.status, body.error?.code, body.error?.error_subcode, body)
      }
      return body as T
    },
  }
}

export type GraphClient = ReturnType<typeof createGraphClient>
