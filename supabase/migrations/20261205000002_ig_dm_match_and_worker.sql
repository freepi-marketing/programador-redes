-- supabase/migrations/20261205000002_ig_dm_match_and_worker.sql
-- Emparejamiento automático y cola del worker para DMs en comentarios e Historias de Instagram.

-- Actualiza el disparador de comentarios para encolar respuesta pública (si hay), DM privado en Instagram (si dm_enabled), o ambos.
create or replace function public.post_comments_auto_reply() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_network text;
  v_is_ad boolean;
  v_rule uuid;
  v_replies text[];
  v_dm_enabled boolean;
  v_dm_text text;
  v_dm_buttons jsonb;
  v_n integer;
  v_text text;
begin
  if new.is_own or new.status <> 'new' or new.auto_state is not null or new.dm_state is not null then
    return new;
  end if;
  -- Postgres corre este disparador aunque el upsert termine en conflicto: lo que ya existe no se toca.
  if exists (select 1 from public.post_comments c where c.social_account_id = new.social_account_id and c.external_comment_id = new.external_comment_id) then
    return new;
  end if;
  begin
    select a.network::text into v_network from public.social_accounts a where a.id = new.social_account_id;
    select coalesce(bool_or(p.is_ad), false) into v_is_ad from public.comment_posts p
    where p.social_account_id = new.social_account_id and p.external_post_id = new.external_post_id;
    select m.rule_id into v_rule
    from public.match_comment_rule(new.brand_id, v_network, v_is_ad, new.social_account_id::text || '|' || new.external_post_id, new.text, new.commented_at) m;
    if v_rule is null then return new; end if;

    select r.replies, r.dm_enabled, r.dm_text, r.dm_buttons
    into v_replies, v_dm_enabled, v_dm_text, v_dm_buttons
    from public.comment_rules r
    where r.id = v_rule;

    if cardinality(v_replies) > 0 then
      update public.comment_rules set next_reply = next_reply + 1 where id = v_rule returning next_reply - 1 into v_n;
      v_text := v_replies[(v_n % cardinality(v_replies)) + 1];
      v_text := btrim(regexp_replace(replace(v_text, '{nombre}', coalesce(new.author_name, '')), '[ \t]{2,}', ' ', 'g'));
      new.auto_rule_id := v_rule;
      new.auto_state := 'queued';
      new.auto_queued_at := now();
      new.auto_reply_text := v_text;
    end if;

    if v_dm_enabled and v_network = 'instagram' and v_dm_text is not null then
      new.auto_rule_id := v_rule;
      new.dm_state := 'queued';
      new.dm_queued_at := now();
      new.dm_text := btrim(regexp_replace(replace(v_dm_text, '{nombre}', coalesce(new.author_name, '')), '[ \t]{2,}', ' ', 'g'));
      new.dm_buttons := coalesce(v_dm_buttons, '[]'::jsonb);
    end if;
  exception when others then
    raise warning 'post_comments_auto_reply: % (%)', sqlerrm, sqlstate;
  end;
  return new;
end $$;

-- Qué regla de Historias respondería a una respuesta o mención en Instagram.
create function public.match_ig_story_rule(
  p_brand_id uuid, p_trigger_type text, p_text text, p_at timestamptz, p_preview boolean default false
) returns table (rule_id uuid, reason text)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_enabled boolean;
  v_block text[];
  v_text text := ' ' || public.normalize_comment_text(p_text) || ' ';
  v_word text;
begin
  select b.auto_replies_enabled, b.auto_reply_block_words into v_enabled, v_block from public.brands b where b.id = p_brand_id;
  if not found then return query select null::uuid, 'no_brand'::text; return; end if;
  if not v_enabled and not p_preview then return query select null::uuid, 'off'::text; return; end if;
  if p_trigger_type = 'story_reply' then
    foreach v_word in array v_block loop
      if position(' ' || v_word || ' ' in v_text) > 0 then return query select null::uuid, 'blocked:' || v_word; return; end if;
    end loop;
  end if;
  return query
    select r.id, 'match'::text
    from public.ig_story_rules r
    where r.brand_id = p_brand_id
      and r.trigger_type = p_trigger_type
      and (p_preview or (r.enabled and r.enabled_at <= p_at))
      and (r.keywords is null or exists (select 1 from unnest(r.keywords) k where position(' ' || k || ' ' in v_text) > 0))
    order by r.position, r.created_at
    limit 1;
  if not found then return query select null::uuid, 'no_match'::text; end if;
end $$;
revoke all on function public.match_ig_story_rule(uuid, text, text, timestamptz, boolean) from public, anon;
grant execute on function public.match_ig_story_rule(uuid, text, text, timestamptz, boolean) to authenticated, service_role;

-- Encola el DM al guardar un evento nuevo de Historia recibido del webhook.
create function public.ig_dm_events_auto_match() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_rule uuid;
  v_dm_text text;
  v_dm_buttons jsonb;
begin
  if new.dm_state is not null then return new; end if;
  if exists (select 1 from public.ig_dm_events e where e.social_account_id = new.social_account_id and e.external_message_id = new.external_message_id) then
    return new;
  end if;
  begin
    select m.rule_id into v_rule
    from public.match_ig_story_rule(new.brand_id, new.trigger_type, new.text, new.event_at) m;
    if v_rule is null then return new; end if;
    select r.dm_text, r.dm_buttons into v_dm_text, v_dm_buttons
    from public.ig_story_rules r where r.id = v_rule;
    new.rule_id := v_rule;
    new.dm_state := 'queued';
    new.dm_queued_at := now();
    new.dm_text := btrim(regexp_replace(replace(v_dm_text, '{nombre}', ''), '[ \t]{2,}', ' ', 'g'));
    new.dm_buttons := coalesce(v_dm_buttons, '[]'::jsonb);
  exception when others then
    raise warning 'ig_dm_events_auto_match: % (%)', sqlerrm, sqlstate;
  end;
  return new;
end $$;
create trigger ig_dm_events_auto_match before insert on public.ig_dm_events
  for each row execute function public.ig_dm_events_auto_match();

-- Worker: reclamar DMs privados pendientes de comentarios de Instagram.
create function public.claim_comment_dms(p_limit integer)
returns table (
  id uuid,
  social_account_id uuid,
  external_comment_id text,
  auto_rule_id uuid,
  dm_text text,
  dm_buttons jsonb
)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  update public.post_comments c
  set dm_state = 'verify', dm_error = 'El envío del DM se interrumpió; revisa en Instagram si salió.'
  where c.dm_state = 'sending' and c.dm_claimed_at < now() - interval '10 minutes';

  update public.post_comments c
  set dm_state = 'cancelled', dm_error = x.reason
  from (
    select q.id, case
      when r.id is null then 'La regla se borró.'
      when not b.auto_replies_enabled then 'Las respuestas automáticas de la marca están apagadas.'
      when not r.enabled or not r.dm_enabled then 'El DM de la regla está pausado.'
      when q.dm_queued_at < now() - interval '24 hours' then 'Pasaron más de 24 horas en cola.'
      when q.commented_at < now() - interval '7 days' then 'Pasó la ventana de 7 días de Instagram para responder por DM.'
    end as reason
    from public.post_comments q
    join public.brands b on b.id = q.brand_id
    left join public.comment_rules r on r.id = q.auto_rule_id
    where q.dm_state = 'queued'
  ) x
  where c.id = x.id and x.reason is not null;

  return query
  update public.post_comments c
  set dm_state = 'sending', dm_claimed_at = now()
  where c.id in (
    select q.id
    from public.post_comments q
    join public.social_accounts a on a.id = q.social_account_id
    where q.dm_state = 'queued' and (a.quota_high_until is null or a.quota_high_until < now())
    order by q.dm_queued_at
    limit p_limit
    for update of q skip locked
  )
  returning c.id, c.social_account_id, c.external_comment_id, c.auto_rule_id, c.dm_text, coalesce(c.dm_buttons, '[]'::jsonb);
end $$;
revoke all on function public.claim_comment_dms(integer) from public, anon, authenticated;
grant execute on function public.claim_comment_dms(integer) to service_role;

create function public.finish_comment_dm(p_comment_id uuid, p_outcome text, p_error text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_rule uuid;
  v_auto_state text;
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'verify') then
    raise exception 'bad_outcome' using errcode = 'P0001';
  end if;
  update public.post_comments
  set dm_state = case p_outcome when 'sent' then 'sent' when 'retry' then 'queued' when 'failed' then 'failed' else 'verify' end,
      dm_error = case when p_outcome in ('failed', 'verify') then p_error end,
      dm_claimed_at = null,
      dm_sent_at = case when p_outcome = 'sent' then now() else dm_sent_at end,
      notified_at = case when p_outcome = 'sent' and auto_state is null then coalesce(notified_at, now()) else notified_at end
  where id = p_comment_id and dm_state = 'sending'
  returning auto_rule_id, auto_state into v_rule, v_auto_state;
  -- Si la regla es solo-DM (sin respuesta pública), cuenta el envío aquí para no duplicar.
  if found and p_outcome = 'sent' and v_rule is not null and v_auto_state is null then
    update public.comment_rules set sent_count = sent_count + 1, last_sent_at = now() where id = v_rule;
  end if;
end $$;
revoke all on function public.finish_comment_dm(uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_comment_dm(uuid, text, text) to service_role;

-- Worker: reclamar DMs pendientes de Historias de Instagram.
create function public.claim_story_dms(p_limit integer)
returns table (
  id uuid,
  social_account_id uuid,
  sender_igsid text,
  rule_id uuid,
  dm_text text,
  dm_buttons jsonb
)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  update public.ig_dm_events e
  set dm_state = 'verify', dm_error = 'El envío del DM se interrumpió; revisa en Instagram si salió.'
  where e.dm_state = 'sending' and e.dm_claimed_at < now() - interval '10 minutes';

  update public.ig_dm_events e
  set dm_state = 'cancelled', dm_error = x.reason
  from (
    select q.id, case
      when r.id is null then 'La regla se borró.'
      when not b.auto_replies_enabled then 'Las respuestas automáticas de la marca están apagadas.'
      when not r.enabled then 'La regla está pausada.'
      when q.event_at < now() - interval '24 hours' then 'Pasó la ventana de 24 horas de Instagram.'
    end as reason
    from public.ig_dm_events q
    join public.brands b on b.id = q.brand_id
    left join public.ig_story_rules r on r.id = q.rule_id
    where q.dm_state = 'queued'
  ) x
  where e.id = x.id and x.reason is not null;

  return query
  update public.ig_dm_events e
  set dm_state = 'sending', dm_claimed_at = now()
  where e.id in (
    select q.id
    from public.ig_dm_events q
    join public.social_accounts a on a.id = q.social_account_id
    where q.dm_state = 'queued' and (a.quota_high_until is null or a.quota_high_until < now())
    order by q.dm_queued_at
    limit p_limit
    for update of q skip locked
  )
  returning e.id, e.social_account_id, e.sender_igsid, e.rule_id, e.dm_text, coalesce(e.dm_buttons, '[]'::jsonb);
end $$;
revoke all on function public.claim_story_dms(integer) from public, anon, authenticated;
grant execute on function public.claim_story_dms(integer) to service_role;

create function public.finish_story_dm(p_event_id uuid, p_outcome text, p_error text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_rule uuid;
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'verify') then
    raise exception 'bad_outcome' using errcode = 'P0001';
  end if;
  update public.ig_dm_events
  set dm_state = case p_outcome when 'sent' then 'sent' when 'retry' then 'queued' when 'failed' then 'failed' else 'verify' end,
      dm_error = case when p_outcome in ('failed', 'verify') then p_error end,
      dm_claimed_at = null,
      dm_sent_at = case when p_outcome = 'sent' then now() else dm_sent_at end
  where id = p_event_id and dm_state = 'sending'
  returning rule_id into v_rule;
  if found and p_outcome = 'sent' and v_rule is not null then
    update public.ig_story_rules set sent_count = sent_count + 1, last_sent_at = now() where id = v_rule;
  end if;
end $$;
revoke all on function public.finish_story_dm(uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_story_dm(uuid, text, text) to service_role;

-- Actualizar telegram_pending_comments: si un comentario es solo-DM y está en camino/enviado/verify, no avisa; si falló, sí avisa.
create or replace view public.telegram_pending_comments with (security_invoker = true) as
select *
from (
  select distinct on (a.network, a.external_id, c.external_comment_id)
    c.id,
    a.network::text || ':' || a.external_id || ':' || c.external_comment_id as entity,
    c.commented_at, c.author_name, c.text,
    public.telegram_brands(a.network, a.external_id) as brand,
    a.network::text as network, a.display_name as account, a.external_id,
    p.ad_name,
    coalesce(c.auto_state, c.dm_state) as auto_state
  from public.post_comments c
  join public.social_accounts a on a.id = c.social_account_id
  left join public.comment_posts p on p.social_account_id = c.social_account_id and p.external_post_id = c.external_post_id and p.is_ad
  where c.notified_at is null and not c.is_own
    and (
      (c.auto_state is null and (c.dm_state is null or c.dm_state in ('failed', 'cancelled')))
      or c.auto_state in ('failed', 'cancelled')
      or c.dm_state = 'failed'
    )
  order by a.network, a.external_id, c.external_comment_id, a.id
) p
where not exists (select 1 from public.notifications_sent n where n.kind = 'comment' and n.entity = p.entity and n.threshold = 0);

-- Bandeja: origen 'automaticas' incluye también comentarios que dispararon solo DM.
create or replace function public.inbox_matching_posts(p_account_ids uuid[], p_status text, p_origin text, p_limit integer)
returns table (external_post_id text)
language sql stable security invoker set search_path = ''
as $$
  select c.external_post_id
  from public.post_comments c
  where c.social_account_id = any (p_account_ids)
    and (p_status = 'todos' or (p_status = 'nuevos' and c.status = 'new' and not c.is_own) or (p_status = 'respondidos' and c.status = 'answered'))
    and case p_origin
      when 'todos' then true
      when 'automaticas' then (c.auto_state is not null or c.dm_state is not null)
      else (p_origin = 'anuncios') = exists (
        select 1 from public.comment_posts p
        where p.social_account_id = c.social_account_id and p.external_post_id = c.external_post_id and p.is_ad
      )
    end
  order by c.commented_at desc
  limit p_limit
$$;
