-- Etapa 0c: Claude prepara una acción y la persona la confirma en el chat.
-- prepare_confirmation guarda la acción exacta y una huella de la publicación;
-- confirm_action la ejecuta solo si es de quien llama, viene del mismo cliente OAuth,
-- no venció (10 min), no se usó y la publicación no cambió.

-- Huella de lo que sale: texto, fecha y, por red, cuenta, formato, texto propio, opciones,
-- estado, punto sin retorno y archivos en orden. Si algo cambia, la huella cambia.
create function public.post_fingerprint(p_post_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select md5(coalesce((
    select jsonb_build_object(
      'caption', p.base_caption,
      'scheduled_at', p.scheduled_at,
      'targets', coalesce((
        select jsonb_agg(jsonb_build_object(
          'account', t.social_account_id,
          'format', t.format,
          'override', t.caption_override,
          'options', t.options,
          'status', t.status,
          'committed', t.committed_at,
          'media', (
            select coalesce(jsonb_agg(m.media_asset_id order by m.position), '[]'::jsonb)
            from public.post_target_media m where m.post_target_id = t.id
          )
        ) order by t.social_account_id)
        from public.post_targets t where t.post_id = p.id
      ), '[]'::jsonb)
    )::text
    from public.posts p where p.id = p_post_id
  ), ''));
$$;
revoke all on function public.post_fingerprint(uuid) from public, anon, authenticated;
grant execute on function public.post_fingerprint(uuid) to service_role;

create table public.claude_confirmations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  action text not null check (action in ('schedule', 'publish_now', 'reschedule', 'unschedule', 'approve')),
  post_id uuid not null references public.posts (id) on delete cascade,
  scheduled_at timestamptz,
  fingerprint text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz
);
create index claude_confirmations_post_idx on public.claude_confirmations (post_id);
alter table public.claude_confirmations enable row level security;
create policy claude_confirmations_own_read on public.claude_confirmations for select to authenticated
  using (user_id = auth.uid());
grant select on public.claude_confirmations to authenticated;
grant all on public.claude_confirmations to service_role;

-- No cambia nada de la publicación: solo guarda qué se va a hacer.
create function public.prepare_confirmation(
  p_action text,
  p_post_id uuid,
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
  insert into public.claude_confirmations (user_id, client_id, action, post_id, scheduled_at, fingerprint)
    values (
      auth.uid(), v_client, p_action, p_post_id,
      case when p_action in ('schedule', 'reschedule') then p_scheduled_at end,
      public.post_fingerprint(p_post_id)
    )
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.prepare_confirmation(text, uuid, timestamptz) from public, anon;
grant execute on function public.prepare_confirmation(text, uuid, timestamptz) to authenticated, service_role;

-- Ejecuta lo preparado en una sola transacción. Programar o publicar ya también aprueba:
-- el sí en el chat es la aprobación (approved_by = quien confirma).
create function public.confirm_action(p_confirmation_id uuid) returns jsonb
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

  return jsonb_build_object(
    'action', c.action,
    'post_id', c.post_id,
    'scheduled_at', (select scheduled_at from public.posts where id = c.post_id)
  );
end $$;
revoke all on function public.confirm_action(uuid) from public, anon;
grant execute on function public.confirm_action(uuid) to authenticated, service_role;
