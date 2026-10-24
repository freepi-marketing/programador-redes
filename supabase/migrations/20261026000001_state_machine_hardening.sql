-- Endurecimiento de la máquina de estados antes del motor de publicación (revisión del Plan 2).
alter table public.post_targets
  add column lease_token uuid,
  add column claim_count integer not null default 0,
  add column retry_requested_at timestamptz;

-- 1. Borrar una publicación también pasa por la guarda (la cascada a post_targets corre como el dueño y no la revisa).
create function public.guard_posts_delete() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    perform public.assert_post_editable(old.id);
  end if;
  return old;
end $$;
create trigger posts_guard_delete before delete on public.posts
  for each row execute function public.guard_posts_delete();

-- Los medios solo los borra el servidor, para borrar también el archivo en R2.
revoke delete on public.media_assets from authenticated;

-- 2. Acciones en nombre de un miembro del equipo (para el servidor: MCP de Claude, Telegram).
create function public.is_team_user(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    join public.allowed_emails a on a.email = lower(u.email)
    where u.id = p_user and u.email_confirmed_at is not null
  );
$$;

create function public.require_team_user(p_user uuid) returns void
language plpgsql stable set search_path = ''
as $$
begin
  if p_user is null or not public.is_team_user(p_user) then
    raise exception 'not_team_member' using errcode = '42501';
  end if;
end $$;

revoke all on function public.is_team_user(uuid), public.require_team_user(uuid) from public, anon, authenticated;
grant execute on function public.is_team_user(uuid), public.require_team_user(uuid) to service_role;

create function public.schedule_post_as(p_post_id uuid, p_actor uuid) returns void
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

  select auto_approve_claude into v_auto from public.brands where id = v_post.brand_id;
  if v_post.source = 'claude' and not v_auto then
    update public.post_targets
      set status = 'pending_approval', next_attempt_at = null, attempts = 0, claim_count = 0,
          lease_token = null, retry_requested_at = null, last_error = null, checkpoint = null
      where post_id = p_post_id;
    -- Una aprobación vieja no cuenta para la nueva programación.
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

create function public.approve_post_as(p_post_id uuid, p_actor uuid) returns void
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

-- 5. Bloquea los destinos antes de revisar: si un worker acaba de tomar uno, esperamos y lo vemos "publicando".
create function public.unschedule_post_as(p_post_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_user(p_actor);
  perform 1 from public.post_targets where post_id = p_post_id for update;
  if exists (select 1 from public.post_targets where post_id = p_post_id and status = 'publishing') then
    raise exception 'post_publishing' using errcode = '55000';
  end if;
  update public.post_targets
    set status = 'draft', next_attempt_at = null, checkpoint = null, lease_token = null, retry_requested_at = null
    where post_id = p_post_id and status in ('pending_approval', 'scheduled', 'failed', 'expired', 'paused');
end $$;

-- Reintentar es "publícalo ahora aunque vaya tarde": la hora de referencia pasa a ser la del reintento.
create function public.retry_target_as(p_target_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_user(p_actor);
  update public.post_targets
    set status = 'scheduled', next_attempt_at = now(), attempts = 0, claim_count = 0, lease_token = null,
        last_error = null, checkpoint = null, retry_requested_at = now()
    where id = p_target_id and status in ('failed', 'expired');
  if not found then
    raise exception 'target_not_retryable' using errcode = '22023';
  end if;
end $$;

revoke all on function public.schedule_post_as(uuid, uuid), public.approve_post_as(uuid, uuid),
  public.unschedule_post_as(uuid, uuid), public.retry_target_as(uuid, uuid) from public, anon, authenticated;
grant execute on function public.schedule_post_as(uuid, uuid), public.approve_post_as(uuid, uuid),
  public.unschedule_post_as(uuid, uuid), public.retry_target_as(uuid, uuid) to service_role;

-- Las RPCs del equipo delegan en las de arriba con el usuario de la sesión.
create or replace function public.schedule_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$ begin perform public.schedule_post_as(p_post_id, auth.uid()); end $$;
create or replace function public.approve_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$ begin perform public.approve_post_as(p_post_id, auth.uid()); end $$;
create or replace function public.unschedule_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$ begin perform public.unschedule_post_as(p_post_id, auth.uid()); end $$;
create or replace function public.retry_target(p_target_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$ begin perform public.retry_target_as(p_target_id, auth.uid()); end $$;

-- 4. Una sola definición de "va tarde", usada para vencer y para no reclamar.
-- La hora de referencia es la programada (o la del último reintento manual), nunca next_attempt_at.
create function public.target_overdue(
  p_status public.target_status, p_attempts integer, p_checkpoint jsonb, p_due timestamptz,
  p_grace interval, p_retry_window interval
) returns boolean
language sql stable set search_path = ''
as $$
  select p_status = 'scheduled' and (
    (p_attempts = 0 and p_checkpoint is null and p_due < now() - p_grace)
    or (p_attempts > 0 and p_due < now() - p_retry_window)
  );
$$;
revoke all on function public.target_overdue(public.target_status, integer, jsonb, timestamptz, interval, interval) from public, anon;
grant execute on function public.target_overdue(public.target_status, integer, jsonb, timestamptz, interval, interval) to authenticated, service_role;

drop function public.expire_overdue_targets(interval);
create function public.expire_overdue_targets(
  p_grace interval default interval '2 hours',
  p_retry_window interval default interval '24 hours'
) returns setof public.post_targets
language sql security definer set search_path = ''
as $$
  update public.post_targets t
    set status = 'expired',
        next_attempt_at = null,
        lease_token = null,
        last_error = case
          when t.status = 'pending_approval' then 'No se aprobó antes de la hora programada.'
          when t.attempts > 0 then 'Se dejó de reintentar: pasó demasiado tiempo desde la hora programada.'
          else 'No se publicó a tiempo (más de 2 h de atraso).'
        end
    from public.posts p
    where p.id = t.post_id and (
      public.target_overdue(t.status, t.attempts, t.checkpoint, greatest(p.scheduled_at, t.retry_requested_at), p_grace, p_retry_window)
      or (t.status = 'pending_approval' and p.scheduled_at < now())
    )
    returning t.*;
$$;

-- 3. Reclamo con token de lease (cada actualización del worker lo exige) y tope de reclamos.
drop function public.claim_due_targets(integer, interval);
create function public.claim_due_targets(
  p_limit integer,
  p_lease interval default interval '10 minutes',
  p_grace interval default interval '2 hours',
  p_retry_window interval default interval '24 hours',
  p_max_claims integer default 10
) returns setof public.post_targets
language plpgsql security definer set search_path = ''
as $$
begin
  -- Un destino reclamado demasiadas veces sin terminar (p. ej. tumba al worker) se marca fallido.
  update public.post_targets
    set status = 'failed', next_attempt_at = null, lease_token = null,
        last_error = 'El publicador se detuvo demasiadas veces con esta publicación.'
    where status = 'publishing' and next_attempt_at <= now() and claim_count >= p_max_claims;

  return query
  update public.post_targets t
    set status = 'publishing', next_attempt_at = now() + p_lease,
        lease_token = gen_random_uuid(), claim_count = t.claim_count + 1
    where t.id in (
      select c.id from public.post_targets c
      join public.posts p on p.id = c.post_id
      where c.status in ('scheduled', 'publishing') and c.next_attempt_at <= now()
        and c.claim_count < p_max_claims
        and not public.target_overdue(c.status, c.attempts, c.checkpoint,
                                      greatest(p.scheduled_at, c.retry_requested_at), p_grace, p_retry_window)
      order by c.next_attempt_at
      for update of c skip locked
      limit p_limit
    )
    returning t.*;
end $$;

create function public.extend_lease(p_target_id uuid, p_lease_token uuid, p_lease interval default interval '10 minutes')
returns boolean
language sql security definer set search_path = ''
as $$
  with extended as (
    update public.post_targets set next_attempt_at = now() + p_lease
    where id = p_target_id and lease_token = p_lease_token and status = 'publishing'
    returning 1
  )
  select exists (select 1 from extended);
$$;

-- Medición: el intento se cuenta al reclamar (un archivo que tumba al worker no se reintenta para siempre).
drop function public.claim_media_to_probe(integer, interval);
create function public.claim_media_to_probe(
  p_limit integer,
  p_lease interval default interval '30 minutes',
  p_max_attempts integer default 5
) returns table (id uuid, kind public.media_kind, storage_path text, probe_attempts integer)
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
    returning m.id, m.kind, m.storage_path, m.probe_attempts;
end $$;

revoke all on function public.expire_overdue_targets(interval, interval),
  public.claim_due_targets(integer, interval, interval, interval, integer),
  public.extend_lease(uuid, uuid, interval),
  public.claim_media_to_probe(integer, interval, integer) from public, anon, authenticated;
grant execute on function public.expire_overdue_targets(interval, interval),
  public.claim_due_targets(integer, interval, interval, interval, integer),
  public.extend_lease(uuid, uuid, interval),
  public.claim_media_to_probe(integer, interval, integer) to service_role;

-- Reconectar una cuenta borra de Vault los tokens reemplazados (también si dos reconexiones se cruzan).
create function public.delete_replaced_account_secrets() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from vault.secrets
    where id in (old.access_token_secret_id, old.refresh_token_secret_id)
      and id is distinct from new.access_token_secret_id
      and id is distinct from new.refresh_token_secret_id;
  return new;
end $$;
create trigger social_accounts_replace_secrets
  after update of access_token_secret_id, refresh_token_secret_id on public.social_accounts
  for each row execute function public.delete_replaced_account_secrets();
revoke all on function public.delete_replaced_account_secrets() from public, anon, authenticated;
