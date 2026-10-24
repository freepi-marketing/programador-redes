/** Miniatura en un prefijo propio (2 segmentos); las subidas de la web son `<brandId>/<assetId>/<nombre>` (3), así que no pueden chocar. */
export function thumbnailPathFor(assetId: string): string {
  return `thumbs/${assetId}.jpg`
}
