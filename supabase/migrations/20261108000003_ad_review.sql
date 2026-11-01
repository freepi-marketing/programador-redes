-- updated_at cambia con cada lectura de insights: el aviso de presupuesto se rearma solo si cambió el plan.
alter table public.ad_plans add column budget_changed_at timestamptz;

create function public.stamp_ad_plan_budget() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.budget_mxn is distinct from old.budget_mxn or new.budget_type is distinct from old.budget_type
    or new.starts_on is distinct from old.starts_on or new.ends_on is distinct from old.ends_on then
    new.budget_changed_at := now();
  end if;
  return new;
end $$;
create trigger ad_plans_budget_changed before update of budget_mxn, budget_type, starts_on, ends_on on public.ad_plans
  for each row execute function public.stamp_ad_plan_budget();
revoke all on function public.stamp_ad_plan_budget() from public, anon, authenticated;

-- Dueño ya buscado: no se repite y no le quita turno a otros anuncios.
alter table public.ad_post_links add column owner_checked_at timestamptz;

-- Una campaña se da por detenida tras 2 lecturas seguidas: 2 = ya contada (también lo que nunca corrió aquí).
alter table public.ad_campaign_state add column not_running_reads integer not null default 2;

alter table public.notifications_sent drop constraint notifications_sent_kind_check;
alter table public.notifications_sent add constraint notifications_sent_kind_check check (kind in (
  'activated', 'stats_baseline', 'target_published', 'target_failed', 'target_review', 'milestone', 'comment', 'needs_reconnect',
  'ad_baseline', 'ad_summary', 'ad_cap', 'ad_plan_budget', 'ad_account_problem', 'ad_campaign_stopped', 'ad_account_disconnected'
));

-- Para el filtro de origen: los ids de anuncios no caben en una URL.
create function public.inbox_matching_posts(p_account_ids uuid[], p_status text, p_origin text, p_limit integer)
returns table (external_post_id text)
language sql stable security invoker set search_path = ''
as $$
  select c.external_post_id
  from public.post_comments c
  where c.social_account_id = any (p_account_ids)
    and (p_status = 'todos' or (p_status = 'nuevos' and c.status = 'new' and not c.is_own) or (p_status = 'respondidos' and c.status = 'answered'))
    and (p_origin = 'todos' or (p_origin = 'anuncios') = exists (
      select 1 from public.comment_posts p
      where p.social_account_id = c.social_account_id and p.external_post_id = c.external_post_id and p.is_ad
    ))
  order by c.commented_at desc
  limit p_limit
$$;
revoke all on function public.inbox_matching_posts(uuid[], text, text, integer) from public, anon;
grant execute on function public.inbox_matching_posts(uuid[], text, text, integer) to authenticated, service_role;
