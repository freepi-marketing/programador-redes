-- Confirmaciones de Claude para programar una campaña de email en Brevo (regla de oro de 10 minutos).

alter table public.claude_confirmations drop constraint if exists claude_confirmations_action_check;
alter table public.claude_confirmations drop constraint if exists claude_confirmations_target_check;
alter table public.claude_confirmations
  add constraint claude_confirmations_action_check
    check (action in ('schedule', 'publish_now', 'reschedule', 'unschedule', 'approve', 'reply', 'trash', 'remove', 'dm_reply', 'email_schedule')),
  add constraint claude_confirmations_target_check check (
    case action
      when 'reply' then comment_id is not null and reply_text is not null and post_id is null and items is null and target_ids is null and dm_conversation_id is null
      when 'dm_reply' then dm_conversation_id is not null and reply_text is not null and post_id is null and comment_id is null and items is null and target_ids is null
      when 'trash' then items is not null and post_id is null and comment_id is null and reply_text is null and target_ids is null and dm_conversation_id is null
      when 'email_schedule' then items is not null and post_id is null and comment_id is null and reply_text is null and target_ids is null and dm_conversation_id is null
      when 'remove' then post_id is not null and fingerprint is not null and target_ids is not null
        and cardinality(target_ids) between 1 and 10 and comment_id is null and reply_text is null and items is null and dm_conversation_id is null
      else post_id is not null and fingerprint is not null and comment_id is null and reply_text is null and items is null and target_ids is null and dm_conversation_id is null
    end
  );

create or replace function public.prepare_email_schedule_confirmation(p_payload jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_client text := auth.jwt() ->> 'client_id';
  v_brand_id uuid;
  v_id uuid;
begin
  if public.team_role() not in ('admin', 'community') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_client is null or v_client = '' then
    raise exception 'oauth_client_required' using errcode = 'P0001';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_payload' using errcode = 'P0001';
  end if;
  v_brand_id := (p_payload ->> 'brandId')::uuid;
  if not exists (select 1 from public.brevo_accounts where brand_id = v_brand_id and status = 'active') then
    raise exception 'brevo_account_not_found' using errcode = 'P0002';
  end if;
  delete from public.claude_confirmations where user_id = auth.uid() and created_at < now() - interval '1 day';
  insert into public.claude_confirmations (user_id, client_id, action, items)
    values (auth.uid(), v_client, 'email_schedule', p_payload)
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.consume_email_schedule_confirmation(p_confirmation_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_client text := auth.jwt() ->> 'client_id';
  c public.claude_confirmations;
begin
  if public.team_role() not in ('admin', 'community') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_client is null or v_client = '' then
    raise exception 'oauth_client_required' using errcode = 'P0001';
  end if;
  select * into c from public.claude_confirmations where id = p_confirmation_id for update;
  if not found or c.user_id <> auth.uid() or c.client_id <> v_client or c.action <> 'email_schedule' then
    raise exception 'confirmation_not_found' using errcode = 'P0002';
  end if;
  if c.used_at is not null then
    raise exception 'confirmation_used' using errcode = 'P0001';
  end if;
  if c.expires_at <= now() then
    raise exception 'confirmation_expired' using errcode = 'P0001';
  end if;
  update public.claude_confirmations set used_at = now() where id = c.id;
  return c.items;
end $$;

revoke all on function public.prepare_email_schedule_confirmation(jsonb), public.consume_email_schedule_confirmation(uuid) from public, anon;
grant execute on function public.prepare_email_schedule_confirmation(jsonb), public.consume_email_schedule_confirmation(uuid) to authenticated, service_role;
