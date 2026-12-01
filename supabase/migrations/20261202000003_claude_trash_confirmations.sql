-- Etapa 0d: Claude prepara mandar a la papelera (varias a la vez) o eliminar de redes, y la persona confirma.

alter table public.claude_confirmations
  add column items jsonb,
  add column target_ids uuid[];

alter table public.claude_confirmations drop constraint claude_confirmations_action_check;
alter table public.claude_confirmations drop constraint claude_confirmations_target_check;
alter table public.claude_confirmations
  add constraint claude_confirmations_action_check
    check (action in ('schedule', 'publish_now', 'reschedule', 'unschedule', 'approve', 'reply', 'trash', 'remove')),
  add constraint claude_confirmations_target_check check (
    case action
      when 'reply' then comment_id is not null and reply_text is not null and post_id is null and items is null and target_ids is null
      when 'trash' then items is not null and post_id is null and comment_id is null and reply_text is null and target_ids is null
      when 'remove' then post_id is not null and fingerprint is not null and target_ids is not null
        and cardinality(target_ids) between 1 and 10 and comment_id is null and reply_text is null and items is null
      else post_id is not null and fingerprint is not null and comment_id is null and reply_text is null and items is null and target_ids is null
    end
  );

-- p_items: [{post_id, fingerprint}] con 1 a 20 publicaciones. No cambia nada.
create function public.prepare_trash_confirmation(p_items jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_client text := auth.jwt() ->> 'client_id';
  v_item jsonb;
  v_id uuid;
begin
  perform public.require_team_member();
  if v_client is null or v_client = '' then
    raise exception 'oauth_client_required' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'invalid_items' using errcode = 'P0001';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    perform 1 from public.posts where id = (v_item ->> 'post_id')::uuid;
    if not found then
      raise exception 'post_not_found' using errcode = 'P0002';
    end if;
    if public.post_fingerprint((v_item ->> 'post_id')::uuid) is distinct from v_item ->> 'fingerprint' then
      raise exception 'confirmation_stale' using errcode = 'P0001';
    end if;
  end loop;
  delete from public.claude_confirmations where user_id = auth.uid() and created_at < now() - interval '1 day';
  insert into public.claude_confirmations (user_id, client_id, action, items)
    values (auth.uid(), v_client, 'trash', p_items)
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.prepare_trash_confirmation(jsonb) from public, anon;
grant execute on function public.prepare_trash_confirmation(jsonb) to authenticated, service_role;

create function public.prepare_remove_confirmation(p_post_id uuid, p_expected_fingerprint text, p_target_ids uuid[]) returns uuid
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
  if p_target_ids is null or cardinality(p_target_ids) not between 1 and 10 then
    raise exception 'invalid_items' using errcode = 'P0001';
  end if;
  perform 1 from public.posts where id = p_post_id;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  if (select count(*) from public.post_targets where id = any (p_target_ids) and post_id = p_post_id and status = 'published')
     <> cardinality(p_target_ids) then
    raise exception 'target_not_published' using errcode = 'P0001';
  end if;
  if p_expected_fingerprint is null or public.post_fingerprint(p_post_id) is distinct from p_expected_fingerprint then
    raise exception 'confirmation_stale' using errcode = 'P0001';
  end if;
  delete from public.claude_confirmations where user_id = auth.uid() and created_at < now() - interval '1 day';
  insert into public.claude_confirmations (user_id, client_id, action, post_id, fingerprint, target_ids)
    values (auth.uid(), v_client, 'remove', p_post_id, p_expected_fingerprint, p_target_ids)
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.prepare_remove_confirmation(uuid, text, uuid[]) from public, anon;
grant execute on function public.prepare_remove_confirmation(uuid, text, uuid[]) to authenticated, service_role;

-- Igual que en 20261201000001, más las ramas 'trash' y 'remove'.
create or replace function public.confirm_action(p_confirmation_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_client text := auth.jwt() ->> 'client_id';
  c public.claude_confirmations;
  pc public.post_comments;
  v_at timestamptz;
  v_item jsonb;
  v_post uuid;
  v_ids uuid[] := '{}';
  v_target uuid;
  v_results jsonb := '[]'::jsonb;
  v_one jsonb;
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
    select * into pc from public.post_comments where id = c.comment_id for update;
    if not found then
      raise exception 'comment_not_found' using errcode = 'P0002';
    end if;
    if pc.status = 'answered' then
      raise exception 'comment_answered' using errcode = 'P0001';
    end if;
    update public.claude_confirmations set used_at = now() where id = c.id;
    return jsonb_build_object('action', 'reply', 'comment_id', pc.id, 'reply_text', c.reply_text, 'brand_id', pc.brand_id);
  end if;

  if c.action = 'trash' then
    -- Todo o nada: si una cambió, no se toca ninguna.
    for v_item in select * from jsonb_array_elements(c.items) loop
      v_post := (v_item ->> 'post_id')::uuid;
      perform 1 from public.posts where id = v_post for update;
      if not found then
        raise exception 'post_not_found' using errcode = 'P0002';
      end if;
      perform 1 from public.post_targets where post_id = v_post for update;
      if public.post_fingerprint(v_post) is distinct from v_item ->> 'fingerprint' then
        raise exception 'confirmation_stale' using errcode = 'P0001';
      end if;
      v_ids := v_ids || v_post;
    end loop;
    update public.claude_confirmations set used_at = now() where id = c.id;
    foreach v_post in array v_ids loop
      perform public.trash_post_as(v_post, v_uid);
    end loop;
    return jsonb_build_object(
      'action', 'trash',
      'post_ids', to_jsonb(v_ids),
      'brand_id', (select brand_id from public.posts where id = v_ids[1])
    );
  end if;

  perform 1 from public.posts where id = c.post_id for update;
  perform 1 from public.post_targets where post_id = c.post_id for update;
  if public.post_fingerprint(c.post_id) is distinct from c.fingerprint then
    raise exception 'confirmation_stale' using errcode = 'P0001';
  end if;
  update public.claude_confirmations set used_at = now() where id = c.id;

  if c.action = 'remove' then
    foreach v_target in array c.target_ids loop
      v_one := public.request_target_removal_as(v_target, v_uid);
      -- Manual: la persona ya la borró en la app antes de decir que sí (así lo pide el resumen).
      if v_one ->> 'mode' = 'manual' then
        perform public.mark_target_removed_as(v_target, v_uid, 'manual');
      end if;
      v_results := v_results || jsonb_build_array(v_one);
    end loop;
    return (
      select jsonb_build_object('action', 'remove', 'post_id', p.id, 'brand_id', p.brand_id, 'results', v_results)
      from public.posts p where p.id = c.post_id
    );
  end if;

  if c.action in ('schedule', 'reschedule', 'publish_now') then
    v_at := case when c.action = 'publish_now' then now() + interval '2 minutes' else c.scheduled_at end;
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
    select jsonb_build_object('action', c.action, 'post_id', c.post_id, 'scheduled_at', p.scheduled_at, 'brand_id', p.brand_id, 'timezone', b.timezone)
    from public.posts p join public.brands b on b.id = p.brand_id
    where p.id = c.post_id
  );
end $$;
revoke all on function public.confirm_action(uuid) from public, anon;
grant execute on function public.confirm_action(uuid) to authenticated, service_role;
