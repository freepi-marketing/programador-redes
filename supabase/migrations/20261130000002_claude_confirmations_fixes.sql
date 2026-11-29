-- Ajustes a la etapa 0c (revisión de código).
-- 1. read_post_fingerprint: la huella se lee ANTES de revisar la publicación, y prepare_confirmation
--    exige esa misma huella. Si algo cambió entre la lectura y el guardado, se rechaza (confirmation_stale).
-- 2. prepare_confirmation borra las confirmaciones de quien llama con más de un día.
-- 3. confirm_action también devuelve la marca y su zona, para no leerlas después de ejecutar.

create function public.read_post_fingerprint(p_post_id uuid) returns text
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  perform 1 from public.posts where id = p_post_id;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  return public.post_fingerprint(p_post_id);
end $$;
revoke all on function public.read_post_fingerprint(uuid) from public, anon;
grant execute on function public.read_post_fingerprint(uuid) to authenticated, service_role;

drop function public.prepare_confirmation(text, uuid, timestamptz);

-- No cambia nada de la publicación: solo guarda qué se va a hacer, con la huella que vio quien preparó.
create function public.prepare_confirmation(
  p_action text,
  p_post_id uuid,
  p_expected_fingerprint text,
  p_scheduled_at timestamptz default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_client text := auth.jwt() ->> 'client_id';
  v_id uuid;
begin
  perform public.require_team_member();
  if v_client is null or v_client = '' then
    raise exception 'oauth_client_required' using errcode = 'P0001';
  end if;
  if p_action not in ('schedule', 'publish_now', 'reschedule', 'unschedule', 'approve') then
    raise exception 'invalid_action' using errcode = 'P0001';
  end if;
  if p_action in ('schedule', 'reschedule') and (p_scheduled_at is null or p_scheduled_at <= now()) then
    raise exception 'scheduled_at_in_past' using errcode = '22023';
  end if;
  perform 1 from public.posts where id = p_post_id;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  if p_expected_fingerprint is null or public.post_fingerprint(p_post_id) is distinct from p_expected_fingerprint then
    raise exception 'confirmation_stale' using errcode = 'P0001';
  end if;
  delete from public.claude_confirmations
    where user_id = auth.uid() and created_at < now() - interval '1 day';
  insert into public.claude_confirmations (user_id, client_id, action, post_id, scheduled_at, fingerprint)
    values (
      auth.uid(), v_client, p_action, p_post_id,
      case when p_action in ('schedule', 'reschedule') then p_scheduled_at end,
      p_expected_fingerprint
    )
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.prepare_confirmation(text, uuid, text, timestamptz) from public, anon;
grant execute on function public.prepare_confirmation(text, uuid, text, timestamptz) to authenticated, service_role;

-- Misma lógica que en 20261130000001; además devuelve brand_id y timezone de la marca.
create or replace function public.confirm_action(p_confirmation_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_client text := auth.jwt() ->> 'client_id';
  c public.claude_confirmations;
  v_at timestamptz;
begin
  perform public.require_team_member();
  select * into c from public.claude_confirmations where id = p_confirmation_id for update;
  if not found or c.user_id is distinct from v_uid or c.client_id is distinct from v_client then
    raise exception 'confirmation_not_found' using errcode = 'P0001';
  end if;
  if c.used_at is not null then
    raise exception 'confirmation_used' using errcode = 'P0001';
  end if;
  if c.expires_at <= now() then
    raise exception 'confirmation_expired' using errcode = 'P0001';
  end if;
  perform 1 from public.posts where id = c.post_id for update;
  perform 1 from public.post_targets where post_id = c.post_id for update;
  if public.post_fingerprint(c.post_id) is distinct from c.fingerprint then
    raise exception 'confirmation_stale' using errcode = 'P0001';
  end if;
  update public.claude_confirmations set used_at = now() where id = c.id;

  if c.action in ('schedule', 'reschedule', 'publish_now') then
    v_at := case when c.action = 'publish_now' then now() + interval '2 minutes' else c.scheduled_at end;
    -- Lo programado, fallido o vencido vuelve a borrador antes de cambiar la fecha (no hace nada en un borrador).
    perform public.unschedule_post_as(c.post_id, v_uid);
    update public.posts set scheduled_at = v_at where id = c.post_id;
    perform public.schedule_post_as(c.post_id, v_uid);
    if exists (select 1 from public.post_targets where post_id = c.post_id and status = 'pending_approval') then
      perform public.approve_post_as(c.post_id, v_uid);
    else
      update public.posts set approved_by = v_uid, approved_at = now() where id = c.post_id;
    end if;
  elsif c.action = 'unschedule' then
    perform public.unschedule_post_as(c.post_id, v_uid);
  elsif c.action = 'approve' then
    perform public.approve_post_as(c.post_id, v_uid);
  end if;

  return (
    select jsonb_build_object(
      'action', c.action,
      'post_id', c.post_id,
      'scheduled_at', p.scheduled_at,
      'brand_id', p.brand_id,
      'timezone', b.timezone
    )
    from public.posts p join public.brands b on b.id = p.brand_id
    where p.id = c.post_id
  );
end $$;
revoke all on function public.confirm_action(uuid) from public, anon;
grant execute on function public.confirm_action(uuid) to authenticated, service_role;
