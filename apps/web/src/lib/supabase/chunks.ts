// Con cientos de ids, un `.in()` hace la URL demasiado larga para PostgREST: se parte en grupos.
export const ID_CHUNK = 60

export function chunks<T>(list: T[], size = ID_CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}
