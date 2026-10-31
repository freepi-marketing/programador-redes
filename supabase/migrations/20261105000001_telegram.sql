-- La lectura normal (3 horas) deja de confundirse con la lectura corta de publicaciones recientes.
alter table public.social_accounts add column stats_full_synced_at timestamptz;
update public.social_accounts set stats_full_synced_at = stats_synced_at;

-- La llave se inserta antes de enviar: un corte pierde un mensaje y nunca lo repite.
create table public.notifications_sent (
  kind text not null check (kind in ('activated', 'stats_baseline', 'target_published', 'target_failed', 'target_review', 'milestone', 'comment', 'needs_reconnect')),
  entity text not null,
  threshold bigint not null default 0,
  sent_at timestamptz not null default now(),
  primary key (kind, entity, threshold)
);
alter table public.notifications_sent enable row level security;
grant all on public.notifications_sent to service_role;

create function public.telegram_milestone(p_views bigint) returns bigint
language sql immutable set search_path = ''
as $$
  select max(t) from unnest(array[100, 500, 1000, 5000, 10000, 50000, 100000]::bigint[]) t where t <= p_views
$$;

-- Un TikTok puede estar ligado a dos marcas: el aviso nombra a las dos.
create function public.telegram_brands(p_network public.network, p_external_id text) returns text
language sql stable set search_path = ''
as $$
  select string_agg(distinct b.name, ' / ')
  from public.social_accounts a join public.brands b on b.id = a.brand_id
  where a.network = p_network and a.external_id = p_external_id
$$;

create view public.telegram_pending_targets with (security_invoker = true) as
select *
from (
  select
    case t.status::text when 'published' then 'target_published' when 'failed' then 'target_failed' else 'target_review' end as kind,
    t.id::text as entity,
    t.post_id, t.permalink, t.last_error,
    b.name as brand, a.network::text as network, a.display_name as account
  from public.post_targets t
  join public.social_accounts a on a.id = t.social_account_id
  join public.brands b on b.id = a.brand_id
  where t.status::text in ('published', 'failed', 'needs_review')
) p
where not exists (select 1 from public.notifications_sent n where n.kind = p.kind and n.entity = p.entity and n.threshold = 0);

create view public.telegram_pending_milestones with (security_invoker = true) as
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
    and exists (select 1 from public.notifications_sent m where m.kind = 'stats_baseline' and m.entity = a.network::text || ':' || a.external_id and m.threshold = 0)
  order by a.network, a.external_id, s.external_post_id, s.views desc, a.id
) p
-- >=: si la lectura baja, el hito menor no es nuevo.
where not exists (select 1 from public.notifications_sent n where n.kind = 'milestone' and n.entity = p.entity and n.threshold >= p.threshold);

create view public.telegram_pending_comments with (security_invoker = true) as
select *
from (
  select distinct on (a.network, a.external_id, c.external_comment_id)
    c.id,
    a.network::text || ':' || a.external_id || ':' || c.external_comment_id as entity,
    c.commented_at, c.author_name, c.text,
    public.telegram_brands(a.network, a.external_id) as brand,
    a.network::text as network, a.display_name as account, a.external_id
  from public.post_comments c
  join public.social_accounts a on a.id = c.social_account_id
  where c.notified_at is null and not c.is_own
  order by a.network, a.external_id, c.external_comment_id, a.id
) p
where not exists (select 1 from public.notifications_sent n where n.kind = 'comment' and n.entity = p.entity and n.threshold = 0);

create view public.telegram_pending_reconnects with (security_invoker = true) as
select *
from (
  select distinct on (a.network, a.external_id)
    a.network::text || ':' || a.external_id as entity,
    public.telegram_brands(a.network, a.external_id) as brand,
    a.network::text as network, a.display_name as account, a.external_id
  from public.social_accounts a
  where a.status = 'needs_reconnect'
  order by a.network, a.external_id, a.id
) p
where not exists (select 1 from public.notifications_sent n where n.kind = 'needs_reconnect' and n.entity = p.entity and n.threshold = 0);

-- Corre antes de cada envío. Devuelve true la primera vez: ese turno registra lo existente y no envía nada.
create function public.telegram_prepare() returns boolean
language plpgsql set search_path = ''
as $$
declare
  v_first boolean := not exists (select 1 from public.notifications_sent where kind = 'activated');
begin
  if v_first then
    insert into public.notifications_sent (kind, entity) select kind, entity from public.telegram_pending_targets on conflict do nothing;
    insert into public.notifications_sent (kind, entity) select 'needs_reconnect', entity from public.telegram_pending_reconnects on conflict do nothing;
    update public.post_comments set notified_at = now() where notified_at is null;
  else
    -- Dejó de estar en falla o caída: una falla nueva debe volver a avisar.
    delete from public.notifications_sent n
    where n.kind in ('target_failed', 'target_review')
      and not exists (
        select 1 from public.post_targets t
        where t.id::text = n.entity and t.status::text = case n.kind when 'target_failed' then 'failed' else 'needs_review' end
      );
    delete from public.notifications_sent n
    where n.kind = 'needs_reconnect'
      and not exists (select 1 from public.social_accounts a where a.status = 'needs_reconnect' and a.network::text || ':' || a.external_id = n.entity);
  end if;

  -- Una cuenta que ya se leyó bien entra con su historial como avisado. Una lectura fallida no trae filas: se espera a la siguiente.
  with nuevas as (
    select distinct a.network, a.external_id
    from public.social_accounts a
    where a.stats_synced_at is not null
      and (a.stats_error is null or exists (select 1 from public.post_stats s where s.social_account_id = a.id))
      and not exists (select 1 from public.notifications_sent m where m.kind = 'stats_baseline' and m.entity = a.network::text || ':' || a.external_id and m.threshold = 0)
  ), hitos as (
    insert into public.notifications_sent (kind, entity, threshold)
    select 'milestone', a.network::text || ':' || a.external_id || ':' || s.external_post_id, max(public.telegram_milestone(s.views))
    from public.post_stats s
    join public.social_accounts a on a.id = s.social_account_id
    join nuevas x on x.network = a.network and x.external_id = a.external_id
    where s.views >= 100
    group by a.network, a.external_id, s.external_post_id
    on conflict do nothing
  )
  insert into public.notifications_sent (kind, entity)
  select 'stats_baseline', network::text || ':' || external_id from nuevas
  on conflict do nothing;

  if v_first then
    insert into public.notifications_sent (kind, entity) values ('activated', 'telegram') on conflict do nothing;
  end if;
  return v_first;
end $$;

revoke all on function public.telegram_milestone(bigint) from public, anon, authenticated;
revoke all on function public.telegram_brands(public.network, text) from public, anon, authenticated;
revoke all on function public.telegram_prepare() from public, anon, authenticated;
grant execute on function public.telegram_milestone(bigint), public.telegram_brands(public.network, text), public.telegram_prepare() to service_role;
grant select on public.telegram_pending_targets, public.telegram_pending_milestones, public.telegram_pending_comments, public.telegram_pending_reconnects to service_role;
