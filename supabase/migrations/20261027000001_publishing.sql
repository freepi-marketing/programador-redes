-- Archivo que se publica (puede ser una copia: Instagram solo acepta JPG) y códec del video.
alter table public.media_assets
  add column publish_path text,
  add column publish_mime text,
  add column publish_size_bytes bigint,
  add column video_codec text;

-- Lo mínimo para publicar; las reglas de cada red las revisa la app (packages/publishers).
create function public.assert_post_publishable(p_post_id uuid) returns void
language plpgsql stable set search_path = ''
as $$
begin
  if exists (
    select 1 from public.post_targets t
    join public.social_accounts a on a.id = t.social_account_id
    where t.post_id = p_post_id and a.status <> 'active'
  ) then
    raise exception 'account_not_active' using errcode = '22023', hint = 'Reconecta la cuenta antes de programar.';
  end if;
  if exists (
    select 1 from public.post_targets t
    join public.social_accounts a on a.id = t.social_account_id
    where t.post_id = p_post_id
      and not (a.network = 'facebook' and t.format = 'post')
      and not exists (select 1 from public.post_target_media m where m.post_target_id = t.id)
  ) then
    raise exception 'target_without_media' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.post_target_media m
    join public.post_targets t on t.id = m.post_target_id
    join public.media_assets a on a.id = m.media_asset_id
    where t.post_id = p_post_id and (a.probed_at is null or a.probe_error is not null or a.publish_path is null)
  ) then
    raise exception 'media_not_ready' using errcode = '22023', hint = 'Espera a que terminen de procesarse los archivos.';
  end if;
end $$;
revoke all on function public.assert_post_publishable(uuid) from public, anon;
grant execute on function public.assert_post_publishable(uuid) to authenticated, service_role;

-- schedule_post_as y approve_post_as: iguales a 20261026000001 más assert_post_publishable.
create or replace function public.schedule_post_as(p_post_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_post public.posts;
  v_auto boolean;
begin
  perform public.require_team_user(p_actor);
  select * into v_post from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.post_targets where post_id = p_post_id for update;
  if v_post.scheduled_at is null or v_post.scheduled_at <= now() then
    raise exception 'scheduled_at_in_past' using errcode = '22023';
  end if;
  if not exists (select 1 from public.post_targets where post_id = p_post_id) then
    raise exception 'post_without_targets' using errcode = '22023';
  end if;
  perform public.assert_post_editable(p_post_id);
  perform public.assert_post_publishable(p_post_id);

  select auto_approve_claude into v_auto from public.brands where id = v_post.brand_id;
  if v_post.source = 'claude' and not v_auto then
    update public.post_targets
      set status = 'pending_approval', next_attempt_at = null, attempts = 0, claim_count = 0,
          lease_token = null, retry_requested_at = null, last_error = null, checkpoint = null
      where post_id = p_post_id;
    update public.posts set approved_by = null, approved_at = null where id = p_post_id;
  else
    update public.post_targets t
      set status = 'scheduled', attempts = 0, claim_count = 0, lease_token = null,
          retry_requested_at = null, last_error = null, checkpoint = null,
          next_attempt_at = case when a.network = 'youtube' then now() else v_post.scheduled_at end
      from public.social_accounts a
      where a.id = t.social_account_id and t.post_id = p_post_id;
  end if;
end $$;

create or replace function public.approve_post_as(p_post_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_post public.posts;
begin
  perform public.require_team_user(p_actor);
  select * into v_post from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.post_targets where post_id = p_post_id for update;
  if v_post.scheduled_at is null or v_post.scheduled_at <= now() then
    raise exception 'scheduled_at_in_past' using errcode = '22023';
  end if;
  perform public.assert_post_publishable(p_post_id);
  update public.post_targets t
    set status = 'scheduled',
        next_attempt_at = case when a.network = 'youtube' then now() else v_post.scheduled_at end
    from public.social_accounts a
    where a.id = t.social_account_id and t.post_id = p_post_id and t.status = 'pending_approval';
  if not found then
    raise exception 'nothing_to_approve' using errcode = '22023';
  end if;
  update public.posts set approved_by = p_actor, approved_at = now() where id = p_post_id;
end $$;

-- Meta rechazó el token o el permiso: la cuenta pasa a "reconectar", el destino en curso (si su lease es nuestro)
-- y los demás programados de la cuenta se pausan.
create function public.pause_account(p_account_id uuid, p_target_id uuid, p_lease_token uuid, p_message text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_held boolean;
begin
  update public.social_accounts set status = 'needs_reconnect' where id = p_account_id;
  update public.post_targets
    set status = 'paused', next_attempt_at = null, lease_token = null, claim_count = 0, last_error = p_message
    where id = p_target_id and lease_token = p_lease_token;
  v_held := found;
  update public.post_targets
    set status = 'paused', next_attempt_at = null, last_error = p_message
    where social_account_id = p_account_id and status = 'scheduled';
  return v_held;
end $$;

-- Al reconectar, lo pausado vuelve a programarse a su hora (lo que ya pasó por mucho lo vencerá el worker).
create function public.resume_account_targets(p_account_id uuid) returns integer
language sql security definer set search_path = ''
as $$
  with resumed as (
    update public.post_targets t
      set status = 'scheduled', next_attempt_at = greatest(now(), p.scheduled_at), last_error = null, claim_count = 0
      from public.posts p
      where p.id = t.post_id and t.social_account_id = p_account_id and t.status = 'paused'
      returning 1
  )
  select count(*)::integer from resumed;
$$;

revoke all on function public.pause_account(uuid, uuid, uuid, text), public.resume_account_targets(uuid)
  from public, anon, authenticated;
grant execute on function public.pause_account(uuid, uuid, uuid, text), public.resume_account_targets(uuid)
  to service_role;

-- El reclamo de medición también entrega el tipo y el peso declarados.
drop function public.claim_media_to_probe(integer, interval, integer);
create function public.claim_media_to_probe(
  p_limit integer,
  p_lease interval default interval '30 minutes',
  p_max_attempts integer default 5
) returns table (id uuid, kind public.media_kind, storage_path text, mime text, size_bytes bigint, probe_attempts integer)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  update public.media_assets
    set probe_error = 'No se pudo medir el archivo después de varios intentos.'
    where uploaded_at is not null and probed_at is null and probe_error is null
      and next_probe_at <= now() and probe_attempts >= p_max_attempts;

  return query
  update public.media_assets m
    set next_probe_at = now() + p_lease, probe_attempts = m.probe_attempts + 1
    where m.id in (
      select a.id from public.media_assets a
      where a.uploaded_at is not null and a.probed_at is null and a.probe_error is null
        and a.next_probe_at <= now() and a.probe_attempts < p_max_attempts
      order by a.next_probe_at
      for update skip locked
      limit p_limit
    )
    returning m.id, m.kind, m.storage_path, m.mime, m.size_bytes, m.probe_attempts;
end $$;
revoke all on function public.claim_media_to_probe(integer, interval, integer) from public, anon, authenticated;
grant execute on function public.claim_media_to_probe(integer, interval, integer) to service_role;
