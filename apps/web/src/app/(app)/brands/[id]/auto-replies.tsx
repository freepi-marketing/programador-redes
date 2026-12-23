import { Plus } from 'lucide-react'
import { Badge, ButtonLink, Card, EmptyState } from '@/components/ui'
import { normalizeDmButtons, RULE_NETWORKS, RULE_ORIGINS, type StoryTriggerType } from '@/lib/comments/rules'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { timeAgo } from '@/lib/stats/summary'
import { createClient } from '@/lib/supabase/server'
import { AutoRepliesSettings } from './auto-replies-settings'
import { RuleRowActions } from './rule-row-actions'
import { RuleTester } from './rule-tester'
import { StoryRules, type StoryRuleRow } from './story-rules'

const KEYWORDS_SHOWN = 6

/** Sección de la marca: interruptor, palabras que bloquean, reglas en orden y caja de prueba. */
export async function AutoReplies({ brandId }: { brandId: string }) {
  const supabase = await createClient()
  const [{ data: brand }, { data: rules }, { data: storyRules }, { data: accounts }] = await Promise.all([
    supabase.from('brands').select('auto_replies_enabled, auto_reply_block_words').eq('id', brandId).maybeSingle(),
    supabase.from('comment_rules')
      .select('id, name, keywords, networks, origin, post_keys, max_length, enabled, sent_count, last_sent_at, dm_enabled')
      .eq('brand_id', brandId).order('position').order('created_at'),
    supabase.from('ig_story_rules')
      .select('id, name, trigger_type, keywords, dm_text, dm_buttons, enabled, sent_count')
      .eq('brand_id', brandId).order('position').order('created_at'),
    supabase.from('social_accounts').select('network').eq('brand_id', brandId),
  ])
  if (!brand) return null
  const networks = [...new Set((accounts ?? []).map((a) => a.network as string))].filter((n) => (RULE_NETWORKS as readonly string[]).includes(n))
  const list = rules ?? []
  const storyList: StoryRuleRow[] = (storyRules ?? []).map((r) => ({
    ...r,
    trigger_type: r.trigger_type as StoryTriggerType,
    dm_buttons: normalizeDmButtons(r.dm_buttons),
  }))
  const now = Date.now()
  const originLabel = (id: string) => RULE_ORIGINS.find((o) => o.id === id)?.label ?? id

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2 px-1">
        <div>
          <h2 className="font-display text-[15px] font-semibold text-fg">Respuestas y DMs automáticos</h2>
          <p className="text-meta text-muted">Reglas para comentarios nuevos e historias de Instagram. Lo demás llega a la Bandeja como siempre.</p>
        </div>
      </div>

      {/* Configuración general + Caja de prueba lado a lado */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
        <Card className="rounded-[24px] p-5">
          <AutoRepliesSettings brandId={brandId} enabled={brand.auto_replies_enabled} blockWords={brand.auto_reply_block_words} />
        </Card>
        <Card className="rounded-[24px] p-5">
          <RuleTester brandId={brandId} networks={networks.length ? networks : ['instagram']} />
        </Card>
      </div>

      {/* Reglas de comentarios (izquierda) + DMs en Historias (derecha) en 2 columnas */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
        <Card className="space-y-4 rounded-[24px] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-[13.5px] font-semibold text-fg">Reglas de comentarios</h3>
              <p className="text-meta text-muted">Responden comentarios y envían DM según palabras clave.</p>
            </div>
            <ButtonLink size="sm" variant="primary" href={`/brands/${brandId}/respuestas/nueva`}><Plus aria-hidden />Nueva regla</ButtonLink>
          </div>

          {list.length ? (
            <ul className="space-y-2.5">
              {list.map((rule, i) => (
                <li key={rule.id} className="space-y-2 rounded-[18px] border border-line bg-surface-2 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium text-fg">{rule.name}</span>
                      {rule.dm_enabled && <Badge tone="primary" size="xs">+ DM</Badge>}
                      {rule.enabled ? <Badge tone="success" size="xs">Activa</Badge> : <Badge tone="neutral" size="xs">Pausada</Badge>}
                    </p>
                    <RuleRowActions brandId={brandId} ruleId={rule.id} name={rule.name} enabled={rule.enabled} first={i === 0} last={i === list.length - 1} />
                  </div>
                  <p className="flex flex-wrap gap-1">
                    {rule.keywords.slice(0, KEYWORDS_SHOWN).map((k) => <Badge key={k} tone="info" size="xs">{k}</Badge>)}
                    {rule.keywords.length > KEYWORDS_SHOWN && <Badge tone="neutral" size="xs">+{rule.keywords.length - KEYWORDS_SHOWN}</Badge>}
                  </p>
                  <p className="text-meta text-muted">
                    {rule.networks ? rule.networks.map((n) => NETWORK_LABEL[n as keyof typeof NETWORK_LABEL] ?? n).join(', ') : 'Todas las redes'}
                    {' · '}{originLabel(rule.origin)}
                    {rule.post_keys && ` · ${rule.post_keys.length} ${rule.post_keys.length === 1 ? 'publicación' : 'publicaciones'}`}
                    {rule.max_length && ` · hasta ${rule.max_length} car.`}
                  </p>
                  <p className="text-meta text-muted">
                    {rule.sent_count
                      ? `${rule.sent_count} ${rule.sent_count === 1 ? 'respuesta enviada' : 'respuestas enviadas'}${rule.last_sent_at ? ` · última ${timeAgo(rule.last_sent_at, now)}` : ''}`
                      : 'Sin respuestas todavía'}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Todavía no hay reglas" body="Crea una con las palabras que más se repiten, como “precio” o “info”." />
          )}
        </Card>

        <Card className="rounded-[24px] p-5">
          <StoryRules brandId={brandId} rules={storyList} />
        </Card>
      </div>
    </div>
  )
}
