-- supabase/migrations/20261205000001_ig_dm_rules.sql
-- DMs automáticos en Instagram (v1): soporte DM en comment_rules/post_comments y reglas/eventos de Historias.

-- Valida y normaliza el cuerpo de un DM de Instagram (Button Template si hay botones, texto simple si no).
create function public.validate_dm_payload(p_text text, p_buttons jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_text text := btrim(coalesce(p_text, ''));
  v_buttons jsonb := coalesce(p_buttons, '[]'::jsonb);
  v_len integer;
  v_elem jsonb;
  v_title text;
  v_url text;
  v_out jsonb := '[]'::jsonb;
begin
  if v_text = '' then
    raise exception 'rule_dm_no_text' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_buttons) <> 'array' then
    raise exception 'rule_dm_bad_buttons' using errcode = 'P0001';
  end if;
  v_len := jsonb_array_length(v_buttons);
  if v_len > 3 then
    raise exception 'rule_dm_bad_buttons' using errcode = 'P0001';
  end if;
  if v_len > 0 and char_length(v_text) > 640 then
    raise exception 'rule_dm_text_too_long:640' using errcode = 'P0001';
  end if;
  if v_len = 0 and char_length(v_text) > 1000 then
    raise exception 'rule_dm_text_too_long:1000' using errcode = 'P0001';
  end if;
  for v_elem in select value from jsonb_array_elements(v_buttons) loop
    if jsonb_typeof(v_elem) <> 'object' then
      raise exception 'rule_dm_bad_button' using errcode = 'P0001';
    end if;
    v_title := btrim(coalesce(v_elem->>'title', ''));
    v_url := btrim(coalesce(v_elem->>'url', ''));
    if char_length(v_title) < 1 or char_length(v_title) > 20 then
      raise exception 'rule_dm_bad_button' using errcode = 'P0001';
    end if;
    if char_length(v_url) > 2000 or v_url !~* '^https?://' then
      raise exception 'rule_dm_bad_button' using errcode = 'P0001';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('title', v_title, 'url', v_url));
  end loop;
  return v_out;
end $$;
grant execute on function public.validate_dm_payload(text, jsonb) to authenticated, service_role;

-- Extender comment_rules para permitir DM automático (solo DM o comentario + DM).
alter table public.comment_rules
  drop constraint if exists comment_rules_replies_check,
  add constraint comment_rules_replies_check check (cardinality(replies) between 0 and 5),
  add column dm_enabled boolean not null default false,
  add column dm_text text,
  add column dm_buttons jsonb not null default '[]'::jsonb;

create or replace function public.comment_rules_validate() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_limit integer;
  v_reply text;
begin
  if tg_op = 'INSERT'
     or new.keywords is distinct from old.keywords
     or new.replies is distinct from old.replies
     or new.networks is distinct from old.networks
     or new.name is distinct from old.name
     or new.dm_enabled is distinct from old.dm_enabled
     or new.dm_text is distinct from old.dm_text
     or new.dm_buttons is distinct from old.dm_buttons then
    new.name := btrim(new.name);
    new.keywords := public.normalize_comment_words(new.keywords);
    if cardinality(new.keywords) = 0 then raise exception 'rule_no_keywords' using errcode = 'P0001'; end if;
    new.replies := array(select btrim(r) from unnest(coalesce(new.replies, '{}')) r where btrim(r) <> '');
    if not new.dm_enabled and cardinality(new.replies) = 0 then
      raise exception 'rule_no_replies' using errcode = 'P0001';
    end if;
    if cardinality(new.replies) > 0 then
      -- Mismos límites que COMMENT_TEXT_LIMIT en @programador/publishers/rules.
      select min(case n when 'tiktok' then 150 when 'instagram' then 2200 else 8000 end) into v_limit
      from unnest(coalesce(new.networks, (
        select array_agg(distinct a.network::text) from public.social_accounts a
        where a.brand_id = new.brand_id and a.network::text in ('instagram', 'facebook', 'tiktok')
      ), array['instagram'])) as n;
      foreach v_reply in array new.replies loop
        if char_length(v_reply) > v_limit then raise exception 'rule_reply_too_long:%', v_limit using errcode = 'P0001'; end if;
      end loop;
    end if;
    if new.dm_enabled then
      new.dm_text := btrim(coalesce(new.dm_text, ''));
      new.dm_buttons := public.validate_dm_payload(new.dm_text, new.dm_buttons);
    else
      new.dm_text := nullif(btrim(coalesce(new.dm_text, '')), '');
      new.dm_buttons := coalesce(new.dm_buttons, '[]'::jsonb);
    end if;
    new.updated_at := now();
  end if;
  if tg_op = 'INSERT' then
    new.position := coalesce((select max(r.position) + 1 from public.comment_rules r where r.brand_id = new.brand_id), 0);
    new.next_reply := 0;
    new.sent_count := 0;
    new.last_sent_at := null;
  end if;
  if new.enabled and (tg_op = 'INSERT' or not old.enabled) then
    new.enabled_at := now();
    new.updated_at := now();
  elsif not new.enabled and tg_op = 'UPDATE' and old.enabled then
    new.updated_at := now();
  end if;
  return new;
end $$;

grant insert (dm_enabled, dm_text, dm_buttons) on public.comment_rules to authenticated;
grant update (dm_enabled, dm_text, dm_buttons) on public.comment_rules to authenticated;

-- Estado independiente del DM privado enviado desde un comentario.
alter table public.post_comments
  add column dm_state text check (dm_state in ('queued', 'sending', 'sent', 'failed', 'cancelled', 'verify')),
  add column dm_text text,
  add column dm_buttons jsonb,
  add column dm_error text,
  add column dm_queued_at timestamptz,
  add column dm_claimed_at timestamptz,
  add column dm_sent_at timestamptz;
create index post_comments_dm_queue on public.post_comments (dm_queued_at) where dm_state in ('queued', 'sending');

-- Reglas para DMs automáticos en Historias de Instagram (respuesta o mención).
create table public.ig_story_rules (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  position integer not null default 0,
  trigger_type text not null check (trigger_type in ('story_reply', 'story_mention')),
  -- null = cualquier respuesta (en story_mention siempre es null).
  keywords text[] check (keywords is null or cardinality(keywords) between 1 and 30),
  dm_text text not null,
  dm_buttons jsonb not null default '[]'::jsonb,
  enabled boolean not null default false,
  enabled_at timestamptz,
  sent_count integer not null default 0,
  last_sent_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ig_story_rules_brand on public.ig_story_rules (brand_id, position);

create function public.ig_story_rules_validate() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_words text[];
begin
  if tg_op = 'INSERT'
     or new.name is distinct from old.name
     or new.trigger_type is distinct from old.trigger_type
     or new.keywords is distinct from old.keywords
     or new.dm_text is distinct from old.dm_text
     or new.dm_buttons is distinct from old.dm_buttons then
    new.name := btrim(new.name);
    if new.trigger_type = 'story_mention' then
      new.keywords := null;
    elsif new.keywords is not null then
      v_words := public.normalize_comment_words(new.keywords);
      new.keywords := case when cardinality(v_words) = 0 then null else v_words end;
    end if;
    new.dm_text := btrim(coalesce(new.dm_text, ''));
    new.dm_buttons := public.validate_dm_payload(new.dm_text, new.dm_buttons);
    new.updated_at := now();
  end if;
  if tg_op = 'INSERT' then
    new.position := coalesce((select max(r.position) + 1 from public.ig_story_rules r where r.brand_id = new.brand_id), 0);
    new.sent_count := 0;
    new.last_sent_at := null;
  end if;
  if new.enabled and (tg_op = 'INSERT' or not old.enabled) then
    new.enabled_at := now();
    new.updated_at := now();
  elsif not new.enabled and tg_op = 'UPDATE' and old.enabled then
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger ig_story_rules_validate before insert or update on public.ig_story_rules
  for each row execute function public.ig_story_rules_validate();

alter table public.ig_story_rules enable row level security;
create policy ig_story_rules_team on public.ig_story_rules for all to authenticated
  using ((select public.is_team_member())) with check ((select public.is_team_member()));
grant select, delete on public.ig_story_rules to authenticated;
grant insert (brand_id, name, trigger_type, keywords, dm_text, dm_buttons, enabled) on public.ig_story_rules to authenticated;
grant update (name, trigger_type, keywords, dm_text, dm_buttons, enabled, position) on public.ig_story_rules to authenticated;
grant all on public.ig_story_rules to service_role;

-- Eventos entrantes del webhook de Meta (respuestas y menciones en Historias de Instagram).
create table public.ig_dm_events (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references public.social_accounts (id) on delete cascade,
  brand_id uuid not null references public.brands (id) on delete cascade,
  external_message_id text not null,
  sender_igsid text not null,
  trigger_type text not null check (trigger_type in ('story_reply', 'story_mention')),
  story_external_id text,
  text text not null default '',
  event_at timestamptz not null,
  rule_id uuid references public.ig_story_rules (id) on delete set null,
  dm_state text check (dm_state in ('queued', 'sending', 'sent', 'failed', 'cancelled', 'verify')),
  dm_text text,
  dm_buttons jsonb,
  dm_error text,
  dm_queued_at timestamptz,
  dm_claimed_at timestamptz,
  dm_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (social_account_id, external_message_id)
);
create index ig_dm_events_queue on public.ig_dm_events (dm_queued_at) where dm_state in ('queued', 'sending');
create index ig_dm_events_brand_created on public.ig_dm_events (brand_id, created_at desc);

alter table public.ig_dm_events enable row level security;
create policy ig_dm_events_team on public.ig_dm_events for select to authenticated
  using ((select public.is_team_member()));
grant select on public.ig_dm_events to authenticated;
grant all on public.ig_dm_events to service_role;
