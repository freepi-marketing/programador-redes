import { IconBrandFacebook, IconBrandInstagram, IconBrandLinkedin, IconBrandTiktok, IconBrandYoutube } from '@tabler/icons-react'
import type { Network } from '@programador/publishers/rules'

const ICON = {
  instagram: IconBrandInstagram,
  facebook: IconBrandFacebook,
  tiktok: IconBrandTiktok,
  youtube: IconBrandYoutube,
  linkedin: IconBrandLinkedin,
} as const

/** Color de marca de cada red (insignias de las cuentas). */
export const NETWORK_COLOR: Record<Network, string> = {
  instagram: '#E1306C',
  facebook: '#0866FF',
  tiktok: '#000000',
  youtube: '#FF0000',
  linkedin: '#0A66C2',
}

export function NetworkIcon({ network, className }: { network: Network; className?: string }) {
  const Icon = ICON[network]
  return <Icon className={className} stroke={2} aria-hidden />
}
