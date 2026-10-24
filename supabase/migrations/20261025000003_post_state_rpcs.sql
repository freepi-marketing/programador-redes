-- El equipo edita el contenido; los estados solo cambian por RPC (aprobar, programar, reintentar) o desde el worker.
alter table public.posts alter column created_by set default auth.uid();

revoke insert, update on public.posts, public.post_targets, public.post_target_media from authenticated;
grant insert (brand_id, base_caption, scheduled_at) on public.posts to authenticated;
grant update (base_caption, scheduled_at) on public.posts to authenticated;
grant insert (post_id, brand_id, social_account_id, format, caption_override, options) on public.post_targets to authenticated;
grant update (format, caption_override, options) on public.post_targets to authenticated;
grant insert (post_target_id, brand_id, media_asset_id, position) on public.post_target_media to authenticated;

-- Una publicación solo se edita si ningún destino está en curso o publicado.
create function public.assert_post_editable(p_post_id uuid) returns void
language plpgsql stable set search_path = ''
as $$
begin
  if exists (
    select 1 from public.post_targets
    where post_id = p_post_id and status not in ('draft', 'failed', 'expired', 'paused')
  ) then
    raise exception 'post_not_editable' using errcode = '55000', hint = 'Desprograma la publicación antes de editarla.';
  end if;
end $$;
revoke all on function public.assert_post_editable(uuid) from public, anon;
grant execute on function public.assert_post_editable(uuid) to authenticated, service_role;

-- Las guardas aplican a ediciones directas del equipo (current_user = authenticated);
-- las RPCs security definer y el worker (service_role) no pasan por ellas.
create function public.guard_posts_edit() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    perform public.assert_post_editable(old.id);
  end if;
  return new;
end $$;
create trigger posts_guard_edit before update on public.posts
  for each row execute function public.guard_posts_edit();

create function public.guard_post_targets_edit() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    perform public.assert_post_editable(coalesce(new.post_id, old.post_id));
  end if;
  return coalesce(new, old);
end $$;
create trigger post_targets_guard_edit before insert or update or delete on public.post_targets
  for each row execute function public.guard_post_targets_edit();

create function public.guard_post_target_media_edit() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    perform public.assert_post_editable(
      (select post_id from public.post_targets where id = coalesce(new.post_target_id, old.post_target_id))
    );
  end if;
  return coalesce(new, old);
end $$;
create trigger post_target_media_guard_edit before insert or update or delete on public.post_target_media
  for each row execute function public.guard_post_target_media_edit();

create function public.require_team_member() returns void
language plpgsql stable set search_path = ''
as $$
begin
  if not public.is_team_member() then
    raise exception 'not_team_member' using errcode = '42501';
  end if;
end $$;
revoke all on function public.require_team_member() from public, anon;
grant execute on function public.require_team_member() to authenticated, service_role;

-- Programa los destinos de una publicación. Lo creado por Claude queda por aprobar salvo que la marca lo autoapruebe.
create function public.schedule_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_post public.posts;
  v_auto boolean;
begin
  perform public.require_team_member();
  select * into v_post from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  if v_post.scheduled_at is null or v_post.scheduled_at <= now() then
    raise exception 'scheduled_at_in_past' using errcode = '22023';
  end if;
  if not exists (select 1 from public.post_targets where post_id = p_post_id) then
    raise exception 'post_without_targets' using errcode = '22023';
  end if;
  perform public.assert_post_editable(p_post_id);

  select auto_approve_claude into v_auto from public.brands where id = v_post.brand_id;
  if v_post.source = 'claude' and not v_auto then
    update public.post_targets
      set status = 'pending_approval', next_attempt_at = null, attempts = 0, last_error = null, checkpoint = null
      where post_id = p_post_id;
  else
    update public.post_targets t
      set status = 'scheduled', attempts = 0, last_error = null, checkpoint = null,
          next_attempt_at = case when a.network = 'youtube' then now() else v_post.scheduled_at end
      from public.social_accounts a
      where a.id = t.social_account_id and t.post_id = p_post_id;
  end if;
end $$;

create function public.approve_post(p_post_id uuid) returns void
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
  if v_post.scheduled_at is null or v_post.scheduled_at <= now() then
    raise exception 'scheduled_at_in_past' using errcode = '22023';
  end if;
  update public.post_targets t
    set status = 'scheduled',
        next_attempt_at = case when a.network = 'youtube' then now() else v_post.scheduled_at end
    from public.social_accounts a
    where a.id = t.social_account_id and t.post_id = p_post_id and t.status = 'pending_approval';
  if not found then
    raise exception 'nothing_to_approve' using errcode = '22023';
  end if;
  update public.posts set approved_by = auth.uid(), approved_at = now() where id = p_post_id;
end $$;

create function public.unschedule_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  if exists (select 1 from public.post_targets where post_id = p_post_id and status = 'publishing') then
    raise exception 'post_publishing' using errcode = '55000';
  end if;
  update public.post_targets
    set status = 'draft', next_attempt_at = null, checkpoint = null
    where post_id = p_post_id and status in ('pending_approval', 'scheduled', 'failed', 'expired', 'paused');
end $$;

create function public.retry_target(p_target_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  update public.post_targets
    set status = 'scheduled', next_attempt_at = now(), attempts = 0, last_error = null, checkpoint = null
    where id = p_target_id and status in ('failed', 'expired');
  if not found then
    raise exception 'target_not_retryable' using errcode = '22023';
  end if;
end $$;

revoke all on function public.schedule_post(uuid), public.approve_post(uuid),
  public.unschedule_post(uuid), public.retry_target(uuid) from public, anon;
grant execute on function public.schedule_post(uuid), public.approve_post(uuid),
  public.unschedule_post(uuid), public.retry_target(uuid) to authenticated, service_role;
