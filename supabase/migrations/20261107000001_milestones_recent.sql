-- Las metas solo avisan en publicaciones de los últimos 30 días: una vieja cuyas métricas llegan tarde no es una meta nueva.
create or replace view public.telegram_pending_milestones with (security_invoker = true) as
select *
from (
  select distinct on (a.network, a.external_id, s.external_post_id)
    a.network::text || ':' || a.external_id || ':' || s.external_post_id as entity,
    public.telegram_milestone(s.views) as threshold,
    s.views, s.saves, s.shares, s.permalink, s.published_at,
    public.telegram_brands(a.network, a.external_id) as brand,
    a.network::text as network, a.display_name as account, a.external_id
  from public.post_stats s
  join public.social_accounts a on a.id = s.social_account_id
  where s.views >= 100
    and s.published_at >= now() - interval '30 days'
    and exists (select 1 from public.notifications_sent m where m.kind = 'stats_baseline' and m.entity = a.network::text || ':' || a.external_id and m.threshold = 0)
  order by a.network, a.external_id, s.external_post_id, s.views desc, a.id
) p
-- >=: si la lectura baja, el hito menor no es nuevo.
where not exists (select 1 from public.notifications_sent n where n.kind = 'milestone' and n.entity = p.entity and n.threshold >= p.threshold);
