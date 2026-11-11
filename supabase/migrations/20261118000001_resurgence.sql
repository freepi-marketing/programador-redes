-- Aviso de repunte: una publicación de 30 a 90 días que vuelve a ganar vistas.
-- Se compara contra una marca guardada (las vistas que tenía al cumplir 30 días o al activarse esto);
-- después de avisar, la marca sube a las vistas actuales para que el siguiente aviso pida otro salto.
alter table public.notifications_sent drop constraint notifications_sent_kind_check;
alter table public.notifications_sent add constraint notifications_sent_kind_check check (kind in (
  'activated', 'stats_baseline', 'target_published', 'target_failed', 'target_review', 'milestone', 'comment', 'needs_reconnect',
  'ad_baseline', 'ad_summary', 'ad_cap', 'ad_plan_budget', 'ad_account_problem', 'ad_campaign_stopped', 'ad_account_disconnected',
  'team_share', 'pauta_budget', 'token_expiring', 'weekly_report', 'resurgence'
));

-- entity = red:cuenta:publicación, igual que en los hitos.
create table public.post_view_baselines (
  entity text primary key,
  views bigint not null,
  set_at timestamptz not null default now()
);
alter table public.post_view_baselines enable row level security;
grant all on public.post_view_baselines to service_role;

-- Corre antes de buscar repuntes: guarda la marca de lo que entra a la ventana y borra lo que ya salió.
create function public.telegram_resurgence_baselines() returns void
language sql set search_path = ''
as $$
  insert into public.post_view_baselines (entity, views)
  select a.network::text || ':' || a.external_id || ':' || s.external_post_id, max(s.views)
  from public.post_stats s
  join public.social_accounts a on a.id = s.social_account_id
  where s.views is not null
    and s.published_at < now() - interval '30 days'
    and s.published_at >= now() - interval '90 days'
    and exists (select 1 from public.notifications_sent m where m.kind = 'stats_baseline' and m.entity = a.network::text || ':' || a.external_id and m.threshold = 0)
  group by a.network, a.external_id, s.external_post_id
  on conflict do nothing;

  delete from public.post_view_baselines b
  where not exists (
    select 1 from public.post_stats s
    join public.social_accounts a on a.id = s.social_account_id
    where a.network::text || ':' || a.external_id || ':' || s.external_post_id = b.entity
      and s.published_at >= now() - interval '90 days'
  );
$$;
revoke all on function public.telegram_resurgence_baselines() from public, anon, authenticated;
grant execute on function public.telegram_resurgence_baselines() to service_role;

-- Repunte: al menos 200 vistas nuevas y 50 % más que la marca. threshold = la marca contra la que se avisa.
create view public.telegram_pending_resurgences with (security_invoker = true) as
select *
from (
  select distinct on (a.network, a.external_id, s.external_post_id)
    a.network::text || ':' || a.external_id || ':' || s.external_post_id as entity,
    b.views as threshold, b.set_at as since,
    s.views, s.views - b.views as gained, s.permalink, s.published_at,
    public.telegram_brands(a.network, a.external_id) as brand,
    a.network::text as network, a.display_name as account, a.external_id
  from public.post_stats s
  join public.social_accounts a on a.id = s.social_account_id
  join public.post_view_baselines b on b.entity = a.network::text || ':' || a.external_id || ':' || s.external_post_id
  where s.published_at < now() - interval '30 days'
    and s.published_at >= now() - interval '90 days'
    and s.views - b.views >= 200
    and s.views * 2 >= b.views * 3
  order by a.network, a.external_id, s.external_post_id, s.views desc, a.id
) p;
-- Sin filtro de "ya avisado": si el aviso salió pero la marca no alcanzó a subir, el worker lo vuelve a ver,
-- la llave evita repetir el mensaje y la marca sube en ese turno.
grant select on public.telegram_pending_resurgences to service_role;
