-- Mensaje para pedirle apoyo al equipo cuando sale una publicación.
alter table public.brands add column team_share boolean not null default false;
update public.brands set team_share = true where name in ('Freeby', 'Freeleads', 'Freepi');

alter table public.notifications_sent drop constraint notifications_sent_kind_check;
alter table public.notifications_sent add constraint notifications_sent_kind_check check (kind in (
  'activated', 'stats_baseline', 'target_published', 'target_failed', 'target_review', 'milestone', 'comment', 'needs_reconnect',
  'ad_baseline', 'ad_summary', 'ad_cap', 'ad_plan_budget', 'ad_account_problem', 'ad_campaign_stopped', 'ad_account_disconnected',
  'team_share'
));

-- Lo ya publicado no genera mensajes.
insert into public.notifications_sent (kind, entity)
select distinct 'team_share', t.post_id::text
from public.post_targets t
where t.status::text = 'published'
on conflict do nothing;

create view public.telegram_pending_team_shares with (security_invoker = true) as
select
  p.id::text as entity,
  b.name as brand,
  jsonb_agg(jsonb_build_object('network', a.network::text, 'permalink', t.permalink) order by a.network, t.id) as links
from public.posts p
join public.brands b on b.id = p.brand_id and b.team_share
join public.post_targets t on t.post_id = p.id and t.status::text = 'published' and t.permalink is not null
join public.social_accounts a on a.id = t.social_account_id
where not exists (
    select 1 from public.post_targets w
    where w.post_id = p.id and w.status::text in ('pending_approval', 'scheduled', 'publishing')
  )
  and not exists (select 1 from public.notifications_sent n where n.kind = 'team_share' and n.entity = p.id::text and n.threshold = 0)
group by p.id, b.name;

grant select on public.telegram_pending_team_shares to service_role;
