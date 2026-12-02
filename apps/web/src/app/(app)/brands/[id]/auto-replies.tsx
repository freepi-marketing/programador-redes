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
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-section text-fg">Respuestas automáticas</h2>
          <p className="text-meta text-muted">Responden solas los comentarios nuevos que traen ciertas palabras. Lo demás llega a la Bandeja como siempre.</p>
        </div>
        <ButtonLink href={`/brands/${brandId}/respuestas/nueva`}><Plus aria-hidden />Nueva regla</ButtonLink>
      </div>

      <Card className="max-w-3xl p-4">
        <AutoRepliesSettings brandId={brandId} enabled={brand.auto_replies_enabled} blockWords={brand.auto_reply_block_words} />
      </Card>

      {list.length ? (
        <ul className="max-w-3xl space-y-2">
          {list.map((rule, i) => (
            <li key={rule.id}>
              <Card className="space-y-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex min-w-0 items-center gap-2">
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
                  {rule.max_length && ` · comentarios de hasta ${rule.max_length} caracteres`}
                </p>
                <p className="text-meta text-muted">
                  {rule.sent_count
                    ? `${rule.sent_count} ${rule.sent_count === 1 ? 'respuesta enviada' : 'respuestas enviadas'}${rule.last_sent_at ? ` · última ${timeAgo(rule.last_sent_at, now)}` : ''}`
                    : 'Sin respuestas todavía'}
                </p>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Todavía no hay reglas" body="Crea una con las palabras que más se repiten, como “precio” o “info”." />
      )}

      <StoryRules brandId={brandId} rules={storyList} />

      <Card className="max-w-3xl p-4">
        <RuleTester brandId={brandId} networks={networks.length ? networks : ['instagram']} />
      </Card>
    </>
  )
}
