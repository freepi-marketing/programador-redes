-- Etapa 0d: papelera y eliminar de las redes.
-- La papelera nunca esconde algo que sigue publicado: primero se elimina de las redes.

alter table public.posts
  add column deleted_at timestamptz,
  add column deleted_by uuid references auth.users (id) on delete set null;
create index posts_deleted_idx on public.posts (deleted_at) where deleted_at is not null;

alter table public.post_targets
  add column removed_at timestamptz,
  add column removed_mode text check (removed_mode in ('api', 'manual')),
  add column removal_attempts integer not null default 0,
  add column removal_requested_by uuid references auth.users (id) on delete set null;
create index post_targets_removing_idx on public.post_targets (next_attempt_at) where status = 'removing';

alter table public.post_stats add column removed_at timestamptz;

-- Qué redes se borran desde aquí. Instagram pasa a 'api' cuando se pruebe en producción (otra migración).
create function public.removal_mode(p_network text) returns text
language sql immutable set search_path = ''
as $$
  select case when p_network in ('facebook', 'linkedin') then 'api' else 'manual' end;
$$;

-- Igual que antes, más: lo que está en la papelera no se edita.
create or replace function public.assert_post_editable(p_post_id uuid) returns void
language plpgsql stable set search_path = ''
as $$
begin
  if exists (select 1 from public.posts where id = p_post_id and deleted_at is not null) then
    raise exception 'post_in_trash' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.post_targets
    where post_id = p_post_id and status not in ('draft', 'failed', 'expired', 'paused')
  ) then
    raise exception 'post_not_editable' using errcode = '55000', hint = 'Desprograma la publicación antes de editarla.';
  end if;
end $$;

-- Interna: la usan trash_post y confirm_action. Si ya está en la papelera, no hace nada.
create function public.trash_post_as(p_post_id uuid, p_actor uuid, p_drafts_only boolean default false) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_post public.posts;
begin
  select * into v_post from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.post_targets where post_id = p_post_id for update;
  if v_post.deleted_at is not null then
    return;
  end if;
  if exists (
    select 1 from public.post_targets
    where post_id = p_post_id and (status in ('publishing', 'removing', 'needs_review') or (committed_at is not null and status <> 'removed'))
  ) then
    raise exception 'post_in_progress' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.post_targets where post_id = p_post_id and status = 'published') then
    raise exception 'post_has_published' using errcode = 'P0001';
  end if;
  if p_drafts_only and exists (
    select 1 from public.post_targets where post_id = p_post_id and status in ('scheduled', 'pending_approval')
  ) then
    raise exception 'post_scheduled' using errcode = 'P0001';
  end if;
  update public.post_targets
    set status = 'draft', next_attempt_at = null, attempts = 0, claim_count = 0, lease_token = null,
        retry_requested_at = null, last_error = null, checkpoint = null
    where post_id = p_post_id and status <> 'removed';
  update public.posts
    set deleted_at = now(), deleted_by = p_actor, approved_by = null, approved_at = null
    where id = p_post_id;
end $$;
revoke all on function public.trash_post_as(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.trash_post_as(uuid, uuid, boolean) to service_role;

create function public.trash_post(p_post_id uuid, p_drafts_only boolean default false) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  perform public.trash_post_as(p_post_id, auth.uid(), p_drafts_only);
end $$;
revoke all on function public.trash_post(uuid, boolean) from public, anon;
grant execute on function public.trash_post(uuid, boolean) to authenticated, service_role;

create function public.restore_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_post public.posts;
begin
  perform public.require_team_member();
  select * into v_post from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  if v_post.deleted_at is null then
    raise exception 'post_not_in_trash' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.post_targets where post_id = p_post_id and status <> 'removed') then
    raise exception 'post_all_removed' using errcode = 'P0001';
  end if;
  update public.posts set deleted_at = null, deleted_by = null where id = p_post_id;
end $$;
revoke all on function public.restore_post(uuid) from public, anon;
grant execute on function public.restore_post(uuid) to authenticated, service_role;

-- "Eliminar ya" desde la papelera. post_stats no tiene llave hacia posts: los números se quedan.
create function public.purge_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  perform 1 from public.posts where id = p_post_id and deleted_at is not null for update;
  if not found then
    raise exception 'post_not_in_trash' using errcode = 'P0001';
  end if;
  delete from public.posts where id = p_post_id;
end $$;
revoke all on function public.purge_post(uuid) from public, anon;
grant execute on function public.purge_post(uuid) to authenticated, service_role;

-- Tarea diaria del worker.
create function public.purge_trash(p_days integer) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.posts where deleted_at < now() - make_interval(days => p_days);
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.purge_trash(integer) from public, anon, authenticated;
grant execute on function public.purge_trash(integer) to service_role;

-- Interna: deja el destino como eliminado, marca su estadística y, si ya no queda ninguna red viva, manda la publicación a la papelera.
create function public.mark_target_removed_as(p_target_id uuid, p_actor uuid, p_mode text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.post_targets;
begin
  update public.post_targets
    set status = 'removed', removed_at = now(), removed_mode = p_mode, next_attempt_at = null, last_error = null
    where id = p_target_id
    returning * into t;
  if t.external_id is not null then
    update public.post_stats set removed_at = now()
      where social_account_id = t.social_account_id and external_post_id = t.external_id and removed_at is null;
  end if;
  if not exists (select 1 from public.post_targets where post_id = t.post_id and status <> 'removed') then
    update public.posts set deleted_at = now(), deleted_by = p_actor where id = t.post_id and deleted_at is null;
  end if;
end $$;
revoke all on function public.mark_target_removed_as(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mark_target_removed_as(uuid, uuid, text) to service_role;

-- Interna. Devuelve {target_id, network, mode, permalink}. En modo manual no cambia nada: la persona la borra en la app.
create function public.request_target_removal_as(p_target_id uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t public.post_targets;
  v_network text;
  v_mode text;
begin
  select * into t from public.post_targets where id = p_target_id for update;
  if not found then
    raise exception 'target_not_found' using errcode = 'P0002';
  end if;
  if t.status <> 'published' then
    raise exception 'target_not_published' using errcode = 'P0001';
  end if;
  select network::text into v_network from public.social_accounts where id = t.social_account_id;
  v_mode := case when t.external_id is null then 'manual' else public.removal_mode(v_network) end;
  if v_mode = 'api' then
    update public.post_targets
      set status = 'removing', removal_attempts = 0, next_attempt_at = null, last_error = null, removal_requested_by = p_actor
      where id = p_target_id;
  end if;
  return jsonb_build_object('target_id', t.id, 'network', v_network, 'mode', v_mode, 'permalink', t.permalink);
end $$;
revoke all on function public.request_target_removal_as(uuid, uuid) from public, anon, authenticated;
grant execute on function public.request_target_removal_as(uuid, uuid) to service_role;

create function public.request_target_removal(p_target_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  return public.request_target_removal_as(p_target_id, auth.uid());
end $$;
revoke all on function public.request_target_removal(uuid) from public, anon;
grant execute on function public.request_target_removal(uuid) to authenticated, service_role;

-- "Ya la borré en la app": cualquier red, solo destinos publicados.
create function public.mark_target_removed_manual(p_target_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  perform 1 from public.post_targets where id = p_target_id and status = 'published' for update;
  if not found then
    raise exception 'target_not_published' using errcode = 'P0001';
  end if;
  perform public.mark_target_removed_as(p_target_id, auth.uid(), 'manual');
end $$;
revoke all on function public.mark_target_removed_manual(uuid) from public, anon;
grant execute on function public.mark_target_removed_manual(uuid) to authenticated, service_role;

-- Worker: toma destinos por borrar. El intento se cuenta al tomarlo; next_attempt_at sirve de candado por 5 minutos.
create function public.claim_removals(p_limit integer)
returns table (id uuid, post_id uuid, social_account_id uuid, external_id text, removal_attempts integer)
language plpgsql security definer set search_path = ''
as $$
begin
  return query
  update public.post_targets t
    set next_attempt_at = now() + interval '5 minutes', removal_attempts = t.removal_attempts + 1
    where t.id in (
      select c.id from public.post_targets c
      where c.status = 'removing' and (c.next_attempt_at is null or c.next_attempt_at <= now())
      order by c.next_attempt_at nulls first, c.id
      limit p_limit
      for update skip locked
    )
    returning t.id, t.post_id, t.social_account_id, t.external_id, t.removal_attempts;
end $$;
revoke all on function public.claim_removals(integer) from public, anon, authenticated;
grant execute on function public.claim_removals(integer) to service_role;

-- p_outcome: removed (o ya no existía), retry (temporal) o failed (regresa a publicada con el error).
create function public.finish_removal(p_target_id uuid, p_outcome text, p_error text default null, p_retry_sec integer default 600) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.post_targets;
begin
  select * into t from public.post_targets where id = p_target_id for update;
  if not found or t.status <> 'removing' then
    return;
  end if;
  if p_outcome = 'removed' then
    perform public.mark_target_removed_as(p_target_id, t.removal_requested_by, 'api');
  elsif p_outcome = 'retry' then
    update public.post_targets set next_attempt_at = now() + make_interval(secs => p_retry_sec), last_error = p_error where id = p_target_id;
  elsif p_outcome = 'failed' then
    update public.post_targets set status = 'published', next_attempt_at = null, last_error = p_error where id = p_target_id;
  else
    raise exception 'invalid_outcome' using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.finish_removal(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.finish_removal(uuid, text, text, integer) to service_role;
