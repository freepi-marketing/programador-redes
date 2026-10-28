import type { Publisher } from '@programador/publishers'

export const isInstagramLogin = (meta: Record<string, unknown>) => meta.login === 'instagram'

/** Mismo publicador de Instagram por dos caminos: Graph de Facebook (página) o Graph de Instagram (login directo). */
export function routeInstagram(viaFacebook: Publisher, direct: Publisher): Publisher {
  return {
    ...viaFacebook,
    publish: (target, ctx, checkpoint) => (isInstagramLogin(ctx.meta) ? direct : viaFacebook).publish(target, ctx, checkpoint),
  }
}
