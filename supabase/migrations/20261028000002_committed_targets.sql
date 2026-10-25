-- Punto sin retorno: el worker marca committed_at justo antes de la llamada que publica de forma irreversible.
-- Un destino comprometido no se desprograma, reintenta, vence ni pausa: si algo falla pasa a "revisar"
-- y una persona confirma si salió (resolve_review).
alter table public.post_targets add column committed_at timestamptz;

-- Igual a 20261026000001 más el bloqueo por destinos comprometidos.
create or replace function public.unschedule_post_as(p_post_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_user(p_actor);
  perform 1 from public.post_targets where post_id = p_post_id for update;
  if exists (select 1 from public.post_targets where post_id = p_post_id and status = 'publishing') then
    raise exception 'post_publishing' using errcode = '55000';
  end if;
  if exists (
    select 1 from public.post_targets
    where post_id = p_post_id and committed_at is not null and status <> 'published'
  ) then
    raise exception 'post_committed' using errcode = '55000',
      hint = 'Un destino pudo haberse publicado; resuélvelo en "Revisar" antes de desprogramar.';
  end if;
  update public.post_targets
    set status = 'draft', next_attempt_at = null, checkpoint = null, lease_token = null, retry_requested_at = null
    where post_id = p_post_id and status in ('pending_approval', 'scheduled', 'failed', 'expired', 'paused');
end $$;

-- Igual a 20261026000001; un destino comprometido se resuelve con resolve_review, no se reintenta a ciegas.
create or replace function public.retry_target_as(p_target_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_user(p_actor);
  if exists (select 1 from public.post_targets where id = p_target_id and committed_at is not null) then
    raise exception 'target_committed' using errcode = '55000',
      hint = 'Este destino pudo haberse publicado; resuélvelo en "Revisar".';
  end if;
  update public.post_targets
    set status = 'scheduled', next_attempt_at = now(), attempts = 0, claim_count = 0, lease_token = null,
        last_error = null, checkpoint = null, retry_requested_at = now()
    where id = p_target_id and status in ('failed', 'expired') and committed_at is null;
  if not found then
    raise exception 'target_not_retryable' using errcode = '22023';
  end if;
end $$;

-- Igual a 20261027000001 más committed_at = null (solo se programan destinos editables, nunca comprometidos).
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
          lease_token = null, retry_requested_at = null, last_error = null, checkpoint = null, committed_at = null
      where post_id = p_post_id;
    update public.posts set approved_by = null, approved_at = null where id = p_post_id;
  else
    update public.post_targets t
      set status = 'scheduled', attempts = 0, claim_count = 0, lease_token = null,
          retry_requested_at = null, last_error = null, checkpoint = null, committed_at = null,
          next_attempt_at = case when a.network = 'youtube' then now() else v_post.scheduled_at end
      from public.social_accounts a
      where a.id = t.social_account_id and t.post_id = p_post_id;
  end if;
end $$;

-- Igual a 20261026000001, pero nunca vence un destino comprometido (puede estar publicado).
create or replace function public.expire_overdue_targets(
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
    where p.id = t.post_id and t.committed_at is null and (
      public.target_overdue(t.status, t.attempts, t.checkpoint, greatest(p.scheduled_at, t.retry_requested_at), p_grace, p_retry_window)
      or (t.status = 'pending_approval' and p.scheduled_at < now())
    )
    returning t.*;
$$;

-- Igual a 20261026000001: lo comprometido se reclama aunque vaya tarde (hay que terminarlo o revisarlo)
-- y, si envenena al worker, pasa a "revisar" en vez de fallar.
create or replace function public.claim_due_targets(
  p_limit integer,
  p_lease interval default interval '10 minutes',
  p_grace interval default interval '2 hours',
  p_retry_window interval default interval '24 hours',
  p_max_claims integer default 10
) returns setof public.post_targets
language plpgsql security definer set search_path = ''
as $$
begin
  update public.post_targets
    set status = case when committed_at is not null then 'needs_review'::public.target_status else 'failed'::public.target_status end,
        next_attempt_at = null, lease_token = null,
        last_error = case
          when committed_at is not null then 'El publicador se detuvo varias veces después de publicar; revisa si salió.'
          else 'El publicador se detuvo demasiadas veces con esta publicación.'
        end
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
        and (c.committed_at is not null
             or not public.target_overdue(c.status, c.attempts, c.checkpoint,
                                          greatest(p.scheduled_at, c.retry_requested_at), p_grace, p_retry_window))
      order by c.next_attempt_at
      for update of c skip locked
      limit p_limit
    )
    returning t.*;
end $$;

-- Igual a 20261027000001; los demás destinos de la cuenta solo se pausan si no están comprometidos.
create or replace function public.pause_account(p_account_id uuid, p_target_id uuid, p_lease_token uuid, p_message text)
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
    where social_account_id = p_account_id and status = 'scheduled' and committed_at is null;
  return v_held;
end $$;

-- Una persona confirma si un destino en "revisar" salió o no.
create function public.resolve_review_as(
  p_target_id uuid, p_actor uuid, p_published boolean, p_permalink text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_user(p_actor);
  if p_published then
    update public.post_targets
      set status = 'published', permalink = coalesce(p_permalink, permalink),
          published_at = coalesce(published_at, now()), lease_token = null, next_attempt_at = null
      where id = p_target_id and status = 'needs_review';
  else
    update public.post_targets
      set status = 'failed', committed_at = null, checkpoint = null, lease_token = null, next_attempt_at = null,
          last_error = 'Se confirmó que no se publicó; puedes reintentar.'
      where id = p_target_id and status = 'needs_review';
  end if;
  if not found then
    raise exception 'target_not_in_review' using errcode = '22023';
  end if;
end $$;

create function public.resolve_review(p_target_id uuid, p_published boolean, p_permalink text default null)
returns void
language plpgsql security definer set search_path = ''
as $$ begin perform public.resolve_review_as(p_target_id, auth.uid(), p_published, p_permalink); end $$;

revoke all on function public.schedule_post_as(uuid, uuid), public.unschedule_post_as(uuid, uuid),
  public.retry_target_as(uuid, uuid), public.resolve_review_as(uuid, uuid, boolean, text),
  public.expire_overdue_targets(interval, interval),
  public.claim_due_targets(integer, interval, interval, interval, integer),
  public.pause_account(uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.schedule_post_as(uuid, uuid), public.unschedule_post_as(uuid, uuid),
  public.retry_target_as(uuid, uuid), public.resolve_review_as(uuid, uuid, boolean, text),
  public.expire_overdue_targets(interval, interval),
  public.claim_due_targets(integer, interval, interval, interval, integer),
  public.pause_account(uuid, uuid, uuid, text)
  to service_role;

revoke all on function public.resolve_review(uuid, boolean, text) from public, anon;
grant execute on function public.resolve_review(uuid, boolean, text) to authenticated, service_role;
