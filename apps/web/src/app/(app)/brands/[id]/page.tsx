import { FallbackImg } from '@/components/ui/fallback-img'
import { withAvatars } from '@/lib/posts/queries'
import { notFound } from 'next/navigation'
import { AtSign, Images, Link2, Plus } from 'lucide-react'
import { Badge, BrandDot, ButtonLink, buttonClass, Card, EmptyState, ListRow, Notice, PageHeader } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { getMyRole } from '@/lib/auth/server-role'
import { connectedVia } from '@/lib/accounts'
import { instagramLoginEnabled } from '@/lib/instagram'
import { linkedInEnabled } from '@/lib/linkedin'
import { notionToken } from '@/lib/notion/config'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'
import { zernioEnabled } from '@/lib/zernio'
import { AdAccountsList } from './ad-accounts'
import { AutoReplies } from './auto-replies'
import { BrevoCard } from './brevo-card'
import { NotionCalendar } from './notion-calendar'
import { VoiceGuideForm } from './voice-guide-form'
import { BrandForm } from '../brand-form'
import { LogoUploader } from '../logo-uploader'
import { updateBrand } from '../actions'

const NETWORK_LABEL = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn' } as const
const STATUS_LABEL = { active: 'Conectada', needs_reconnect: 'Reconectar', disabled: 'Deshabilitada' } as const

export default async function BrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ connected?: string; error?: string; omitidas?: string }>
}) {
  const { id } = await params
  const { connected, error, omitidas } = await searchParams
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('id, name, color, timezone, logo_path, notion_calendar_id, voice_guide').eq('id', id).maybeSingle()
  if (!brand) notFound()
  const logoUrl = brand.logo_path ? await mediaStorage().presignGet(brand.logo_path) : null
  const { data: rawAccounts } = await supabase
    .from('social_accounts')
    .select('id, network, display_name, avatar_url, status, meta')
    .eq('brand_id', id)
    .order('network')
  const accounts = rawAccounts ? await withAvatars(rawAccounts) : rawAccounts
  const [{ data: adAccounts }, { data: brevoAccount }, role] = await Promise.all([
    supabase
      .from('ad_accounts')
      .select('id, name, external_id, currency, status, token_expires_at, last_synced_at, last_error')
      .eq('brand_id', id)
      .order('name'),
    supabase
      .from('brevo_accounts')
      .select('id, brand_id, account_name, account_email, plan_type, status, total_contacts, last_synced_at, last_error')
      .eq('brand_id', id)
      .maybeSingle(),
    getMyRole(),
  ])

  // Enlace normal (no Link): es una ruta de API que inicia el OAuth y no debe precargarse.
  const connectMeta = (
    <a href={`/api/oauth/meta/start?brandId=${id}`} className={buttonClass('secondary')}>
      <Link2 aria-hidden />Conectar Facebook / Instagram
    </a>
  )

  const connectInstagram = instagramLoginEnabled() ? (
    // Enlace normal (no Link): inicia el OAuth y no debe precargarse.
    <a href={`/api/oauth/instagram/start?brandId=${id}`} className={buttonClass('secondary')}>
      <AtSign aria-hidden />Conectar solo Instagram
    </a>
  ) : null
  const connectTikTok = zernioEnabled() ? (
    <ButtonLink href={`/brands/${id}/connect/tiktok`}><NetworkIcon network="tiktok" />Conectar TikTok</ButtonLink>
  ) : null
  const connectLinkedIn = linkedInEnabled() ? (
    // Enlace normal (no Link): inicia el OAuth y no debe precargarse.
    <a href={`/api/oauth/linkedin/start?brandId=${id}`} className={buttonClass('secondary')}>
      <NetworkIcon network="linkedin" />Conectar LinkedIn
    </a>
  ) : null
  const connectButtons = <div className="flex flex-wrap gap-2">{connectMeta}{connectInstagram}{connectTikTok}{connectLinkedIn}</div>

  return (
    <div className="space-y-8">
      <PageHeader
        back={{ href: '/brands', label: 'Marcas' }}
        accent={brand.color}
        title={<><BrandDot color={brand.color} size="md" />{brand.name}</>}
        subtitle={brand.timezone}
        actions={
          <>
            <ButtonLink href={`/brands/${id}/media`}><Images aria-hidden />Biblioteca de medios</ButtonLink>
            <ButtonLink href={`/brands/${id}/posts/new`} variant="primary"><Plus aria-hidden />Nueva publicación</ButtonLink>
          </>
        }
      />

      {connected && <Notice tone="success">Se conectaron {connected} cuenta(s).</Notice>}
      {omitidas && /^\d+$/.test(omitidas) && <Notice tone="active">No se pudieron guardar {omitidas} cuenta(s) publicitaria(s). Intenta de nuevo.</Notice>}
      {error === 'meta' && <Notice>No se pudo conectar con Meta. Intenta de nuevo.</Notice>}
      {error === 'linkedin' && <Notice>No se pudo conectar con LinkedIn. Intenta de nuevo; si sigue, revisa que la app tenga los productos de inicio de sesión y de compartir.</Notice>}
      {error === 'instagram' && <Notice>No se pudo conectar con Instagram. Revisa que la cuenta sea profesional (Empresa o Creador) y vuelve a intentarlo.</Notice>}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-section text-fg">Cuentas conectadas</h2>
          {accounts?.length ? connectButtons : null}
        </div>
        {accounts?.length ? (
          <ul className="space-y-2">
            {accounts.map((a) => (
              <li key={a.id}>
                <ListRow
                  thumb={<FallbackImg src={a.avatar_url} className="size-full object-cover" fallback={<span className="text-group text-muted">{a.display_name.slice(0, 1)}</span>} />}
                  title={a.display_name}
                  meta={[NETWORK_LABEL[a.network], connectedVia(a.network, a.meta)].filter(Boolean).join(' · ')}
                  aside={<Badge tone={a.status === 'active' ? 'success' : 'danger'}>{STATUS_LABEL[a.status]}</Badge>}
                />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Conecta las redes de esta marca" body="Conecta Facebook, Instagram o TikTok de esta marca." action={connectButtons} />
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-section text-fg">Cuentas publicitarias</h2>
          {adAccounts?.length ? connectMeta : null}
        </div>
        {adAccounts?.length ? (
          <AdAccountsList
            brandId={id}
            nowIso={new Date().toISOString()}
            accounts={adAccounts.map((a) => ({
              id: a.id, name: a.name, externalId: a.external_id, currency: a.currency, status: a.status,
              tokenExpiresAt: a.token_expires_at, lastSyncedAt: a.last_synced_at, lastError: a.last_error,
            }))}
          />
        ) : (
          <EmptyState title="Conecta la cuenta publicitaria" body="Con el mismo botón de Meta eliges también tus cuentas publicitarias para ver gasto y resultados." action={connectMeta} />
        )}
      </section>

      <section id="brevo" className="scroll-mt-4 space-y-3">
        <h2 className="text-section text-fg">Email marketing</h2>
        <BrevoCard brandId={id} brandName={brand.name} account={brevoAccount} isAdmin={role === 'admin'} />
      </section>

      <section id="notion" className="scroll-mt-4 space-y-3">
        <h2 className="text-section text-fg">Calendario de Notion</h2>
        <NotionCalendar brandId={id} calendarId={brand.notion_calendar_id} configured={Boolean(notionToken())} />
      </section>

      <section id="voz" className="scroll-mt-4 space-y-3">
        <h2 className="text-section text-fg">Guía de voz</h2>
        <Card className="max-w-3xl p-4">
          <VoiceGuideForm brandId={id} guide={brand.voice_guide} />
        </Card>
      </section>

      <section id="respuestas" className="scroll-mt-4 space-y-3">
        <AutoReplies brandId={brand.id} />
      </section>

      <section className="space-y-3">
        <h2 className="text-section text-fg">Datos de la marca</h2>
        <Card className="max-w-md space-y-5 p-4">
          <LogoUploader brandId={id} logoUrl={logoUrl} />
          <BrandForm
            action={updateBrand.bind(null, id)}
            defaults={{ name: brand.name, color: brand.color, timezone: brand.timezone }}
            submitLabel="Guardar cambios"
          />
        </Card>
      </section>
    </div>
  )
}
