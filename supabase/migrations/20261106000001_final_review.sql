-- Una publicación solo anotada (seen_count sin leer sus comentarios) sigue sin leerse: su primera lectura real es un llenado.
alter table public.comment_posts add column comments_read_at timestamptz;
update public.comment_posts p set comments_read_at = now()
where exists (select 1 from public.post_comments c where c.social_account_id = p.social_account_id and c.external_post_id = p.external_post_id);

-- Meta avisó que la cuenta va alta de cuota: estadísticas y comentarios no leen hasta esa hora. Publicar no lo mira.
alter table public.social_accounts add column quota_high_until timestamptz;

-- Una cuenta en dos marcas puede tener el mismo comentario en dos filas si cambió la que se lee: cuenta una vez.
create function public.count_new_comments() returns bigint
language sql stable set search_path = ''
as $$
  select count(distinct (a.network, a.external_id, c.external_comment_id))
  from public.post_comments c join public.social_accounts a on a.id = c.social_account_id
  where c.status = 'new' and not c.is_own
$$;
revoke all on function public.count_new_comments() from public, anon;
grant execute on function public.count_new_comments() to authenticated, service_role;

-- Por lo mismo, marcar como leído alcanza a las dos filas.
create or replace function public.mark_comment_read(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_team_member() then
    raise exception 'not_team_member' using errcode = '42501';
  end if;
  update public.post_comments c set status = 'read'
  from public.post_comments o
  join public.social_accounts oa on oa.id = o.social_account_id
  join public.social_accounts ca on ca.network = oa.network and ca.external_id = oa.external_id
  where o.id = p_id and c.social_account_id = ca.id and c.external_comment_id = o.external_comment_id and c.status = 'new';
end $$;

-- La base de hitos solo con una lectura limpia: una parcial dejaría lo que falte para avisarlo de golpe después.
create or replace function public.telegram_prepare() returns boolean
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

  -- Una cuenta que ya se leyó bien entra con su historial como avisado. Con avisos o fallida, se espera a la siguiente.
  with nuevas as (
    select distinct a.network, a.external_id
    from public.social_accounts a
    where a.stats_synced_at is not null
      and a.stats_error is null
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
