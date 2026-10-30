/** Quita el token de un mensaje antes de guardarlo o registrarlo. */
export function sanitize(message: string, token?: string | null): string {
  const clean = token ? message.split(token).join('***') : message
  return clean.replace(/(access_token|appsecret_proof)=[^&\s"']+/gi, '$1=***')
}
