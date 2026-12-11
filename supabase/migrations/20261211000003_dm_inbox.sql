-- supabase/migrations/20261211000003_dm_inbox.sql
-- Bandeja de mensajería directa (Instagram DM y Facebook Messenger) + confirmaciones MCP para responder.

create table public.dm_conversations (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null,
  brand_id uuid not null references public.brands (id) on delete cascade,
  network text not null check (network in ('instagram', 'facebook')),
  participant_id text not null,
  participant_name text,
  external_thread_id text,
  status text not null default 'new' check (status in ('new', 'read', 'answered')),
  last_message_at timestamptz not null,
  last_inbound_at timestamptz,
  last_message_preview text not null default '',
  unread_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (social_account_id, participant_id),
  foreign key (social_account_id, brand_id) references public.social_accounts (id, brand_id) on delete cascade
);

create index dm_conversations_time_idx on public.dm_conversations (last_message_at desc);
create index dm_conversations_brand_time_idx on public.dm_conversations (brand_id, last_message_at desc);
create index dm_conversations_new_idx on public.dm_conversations (last_message_at desc) where status = 'new';

create table public.dm_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.dm_conversations (id) on delete cascade,
  social_account_id uuid not null,
  brand_id uuid not null references public.brands (id) on delete cascade,
  external_message_id text not null,
  direction text not null check (direction in ('inbound', 'outbound')),
  sender_id text,
  text text not null default '',
  attachment_type text,
  sent_at timestamptz not null,
  sent_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (social_account_id, external_message_id),
  foreign key (social_account_id, brand_id) references public.social_accounts (id, brand_id) on delete cascade
);

create index dm_messages_conv_time_idx on public.dm_messages (conversation_id, sent_at asc);

alter table public.dm_conversations enable row level security;
alter table public.dm_messages enable row level security;

create policy dm_conversations_team_read on public.dm_conversations for select to authenticated
  using (public.team_role() in ('admin', 'community'));
create policy dm_messages_team_read on public.dm_messages for select to authenticated
  using (public.team_role() in ('admin', 'community'));

grant all on public.dm_conversations, public.dm_messages to service_role;
grant select on public.dm_conversations, public.dm_messages to authenticated;

create or replace function public.count_new_dm_conversations() returns integer
language sql stable security definer set search_path = ''
as $$
  select case
    when public.team_role() in ('admin', 'community') then
      (select count(*)::integer from public.dm_conversations where status = 'new')
    else 0
  end
$$;

create or replace function public.mark_dm_conversation_read(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.team_role() not in ('admin', 'community') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.dm_conversations
    set status = case when status = 'new' then 'read' else status end,
        unread_count = 0,
        updated_at = now()
    where id = p_id;
end $$;

revoke all on function public.count_new_dm_conversations(), public.mark_dm_conversation_read(uuid) from public, anon;
grant execute on function public.count_new_dm_conversations(), public.mark_dm_conversation_read(uuid) to authenticated, service_role;

-- Confirmaciones de Claude para enviar un DM (misma regla de oro de 10 minutos).
alter table public.claude_confirmations
  add column if not exists dm_conversation_id uuid references public.dm_conversations (id) on delete cascade;

alter table public.claude_confirmations drop constraint if exists claude_confirmations_action_check;
alter table public.claude_confirmations drop constraint if exists claude_confirmations_target_check;
alter table public.claude_confirmations
  add constraint claude_confirmations_action_check
    check (action in ('schedule', 'publish_now', 'reschedule', 'unschedule', 'approve', 'reply', 'trash', 'remove', 'dm_reply')),
  add constraint claude_confirmations_target_check check (
    case action
      when 'reply' then comment_id is not null and reply_text is not null and post_id is null and items is null and target_ids is null and dm_conversation_id is null
      when 'dm_reply' then dm_conversation_id is not null and reply_text is not null and post_id is null and comment_id is null and items is null and target_ids is null
      when 'trash' then items is not null and post_id is null and comment_id is null and reply_text is null and target_ids is null and dm_conversation_id is null
      when 'remove' then post_id is not null and fingerprint is not null and target_ids is not null
        and cardinality(target_ids) between 1 and 10 and comment_id is null and reply_text is null and items is null and dm_conversation_id is null
      else post_id is not null and fingerprint is not null and comment_id is null and reply_text is null and items is null and target_ids is null and dm_conversation_id is null
    end
  );

create or replace function public.prepare_dm_reply_confirmation(p_conversation_id uuid, p_text text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_client text := auth.jwt() ->> 'client_id';
  v_text text := btrim(coalesce(p_text, ''));
  v_id uuid;
begin
  if public.team_role() not in ('admin', 'community') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_client is null or v_client = '' then
    raise exception 'oauth_client_required' using errcode = 'P0001';
  end if;
  if v_text = '' or char_length(v_text) > 1000 then
    raise exception 'invalid_reply_text' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.dm_conversations where id = p_conversation_id) then
    raise exception 'conversation_not_found' using errcode = 'P0002';
  end if;
  delete from public.claude_confirmations where user_id = auth.uid() and created_at < now() - interval '1 day';
  insert into public.claude_confirmations (user_id, client_id, action, dm_conversation_id, reply_text)
    values (auth.uid(), v_client, 'dm_reply', p_conversation_id, v_text)
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.consume_dm_reply_confirmation(p_confirmation_id uuid)
returns table (dm_conversation_id uuid, reply_text text)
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
  if not found or c.user_id <> auth.uid() or c.client_id <> v_client or c.action <> 'dm_reply' then
    raise exception 'confirmation_not_found' using errcode = 'P0002';
  end if;
  if c.used_at is not null then
    raise exception 'confirmation_used' using errcode = 'P0001';
  end if;
  if c.expires_at <= now() then
    raise exception 'confirmation_expired' using errcode = 'P0001';
  end if;
  update public.claude_confirmations set used_at = now() where id = c.id;
  return query select c.dm_conversation_id, c.reply_text;
end $$;

revoke all on function public.prepare_dm_reply_confirmation(uuid, text), public.consume_dm_reply_confirmation(uuid) from public, anon;
grant execute on function public.prepare_dm_reply_confirmation(uuid, text), public.consume_dm_reply_confirmation(uuid) to authenticated, service_role;
