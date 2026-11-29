-- Etapa 0c+: Claude prepara responder un comentario y la persona lo confirma.
-- La confirmación guarda el texto exacto. confirm_action revisa el comentario, marca la confirmación
-- como usada y devuelve el texto; el servidor lo envía enseguida con replyToComment
-- (la llamada a Meta o Zernio no puede ir dentro de la base).

alter table public.claude_confirmations
  alter column post_id drop not null,
  alter column fingerprint drop not null,
  add column comment_id uuid references public.post_comments (id) on delete cascade,
  add column reply_text text check (char_length(reply_text) between 1 and 8000);

alter table public.claude_confirmations drop constraint claude_confirmations_action_check;
alter table public.claude_confirmations
  add constraint claude_confirmations_action_check
    check (action in ('schedule', 'publish_now', 'reschedule', 'unschedule', 'approve', 'reply')),
  -- Una respuesta lleva comentario y texto; lo demás, publicación y huella.
  add constraint claude_confirmations_target_check check (
    case when action = 'reply'
      then comment_id is not null and reply_text is not null and post_id is null
      else post_id is not null and fingerprint is not null and comment_id is null and reply_text is null
    end
  );
create index claude_confirmations_comment_idx on public.claude_confirmations (comment_id);

-- No envía nada: solo guarda qué se va a responder.
create function public.prepare_reply_confirmation(p_comment_id uuid, p_text text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_client text := auth.jwt() ->> 'client_id';
  v_text text := btrim(coalesce(p_text, ''));
  c public.post_comments;
  v_id uuid;
begin
  perform public.require_team_member();
  if v_client is null or v_client = '' then
    raise exception 'oauth_client_required' using errcode = 'P0001';
  end if;
  if v_text = '' then
    raise exception 'reply_empty' using errcode = 'P0001';
  end if;
  if char_length(v_text) > 8000 then
    raise exception 'reply_too_long' using errcode = 'P0001';
  end if;
  select * into c from public.post_comments where id = p_comment_id;
  if not found then
    raise exception 'comment_not_found' using errcode = 'P0002';
  end if;
  if c.is_own then
    raise exception 'comment_is_own' using errcode = 'P0001';
  end if;
  if c.status = 'answered' then
    raise exception 'comment_answered' using errcode = 'P0001';
  end if;
  delete from public.claude_confirmations
    where user_id = auth.uid() and created_at < now() - interval '1 day';
  insert into public.claude_confirmations (user_id, client_id, action, comment_id, reply_text)
    values (auth.uid(), v_client, 'reply', p_comment_id, v_text)
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.prepare_reply_confirmation(uuid, text) from public, anon;
grant execute on function public.prepare_reply_confirmation(uuid, text) to authenticated, service_role;

-- Igual que en 20261130000002, más la rama 'reply' (antes de bloquear publicaciones).
create or replace function public.confirm_action(p_confirmation_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_client text := auth.jwt() ->> 'client_id';
  c public.claude_confirmations;
  pc public.post_comments;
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

  if c.action = 'reply' then
    -- Si el comentario se borró, la confirmación se borró con él (on delete cascade); esto es solo por si acaso.
    select * into pc from public.post_comments where id = c.comment_id for update;
    if not found then
      raise exception 'comment_not_found' using errcode = 'P0002';
    end if;
    if pc.status = 'answered' then
      raise exception 'comment_answered' using errcode = 'P0001';
    end if;
    update public.claude_confirmations set used_at = now() where id = c.id;
    return jsonb_build_object(
      'action', 'reply',
      'comment_id', pc.id,
      'reply_text', c.reply_text,
      'brand_id', pc.brand_id
    );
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
