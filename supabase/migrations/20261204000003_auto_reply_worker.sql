-- supabase/migrations/20261204000003_auto_reply_worker.sql
-- Toma respuestas automáticas para enviar. Antes limpia lo que ya no debe salir y lo que quedó a medias.
create function public.claim_auto_replies(p_limit integer)
returns table (id uuid, auto_rule_id uuid, auto_reply_text text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Un reinicio a mitad del envío: no se sabe si salió, así que no se reintenta.
  update public.post_comments c
  set auto_state = 'verify', auto_error = 'El envío se interrumpió; revisa en la red si salió.'
  where c.auto_state = 'sending' and c.auto_claimed_at < now() - interval '10 minutes';

  -- Lo que ya no debe salir vuelve al flujo normal (sigue 'new' y Telegram avisa).
  update public.post_comments c
  set auto_state = 'cancelled', auto_error = x.reason
  from (
    select q.id, case
      when r.id is null then 'La regla se borró.'
      when not b.auto_replies_enabled then 'Las respuestas automáticas de la marca están apagadas.'
      when not r.enabled then 'La regla está pausada.'
      when q.auto_queued_at < now() - interval '24 hours' then 'Pasaron más de 24 horas sin poder enviarla.'
    end as reason
    from public.post_comments q
    join public.brands b on b.id = q.brand_id
    left join public.comment_rules r on r.id = q.auto_rule_id
    where q.auto_state = 'queued'
  ) x
  where c.id = x.id and x.reason is not null;

  return query
  update public.post_comments c
  set auto_state = 'sending', auto_claimed_at = now()
  where c.id in (
    select q.id
    from public.post_comments q
    join public.social_accounts a on a.id = q.social_account_id
    where q.auto_state = 'queued' and (a.quota_high_until is null or a.quota_high_until < now())
    order by q.auto_queued_at
    limit p_limit
    for update of q skip locked
  )
  returning c.id, c.auto_rule_id, c.auto_reply_text;
end $$;
revoke all on function public.claim_auto_replies(integer) from public, anon, authenticated;
grant execute on function public.claim_auto_replies(integer) to service_role;

-- Cierra un envío. Solo actúa sobre lo que está en 'sending'.
-- sent y answered quedan avisados (Telegram calla); failed y cancelled por la marca siguen sin avisar (Telegram avisa).
create function public.finish_auto_reply(p_comment_id uuid, p_outcome text, p_error text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_rule uuid;
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'verify', 'answered') then
    raise exception 'bad_outcome' using errcode = 'P0001';
  end if;
  update public.post_comments
  set auto_state = case p_outcome when 'sent' then 'sent' when 'retry' then 'queued' when 'failed' then 'failed' when 'verify' then 'verify' else 'cancelled' end,
      auto_error = case when p_outcome in ('failed', 'verify', 'answered') then p_error end,
      auto_claimed_at = null,
      notified_at = case when p_outcome in ('sent', 'answered') then coalesce(notified_at, now()) else notified_at end
  where id = p_comment_id and auto_state = 'sending'
  returning auto_rule_id into v_rule;
  if found and p_outcome = 'sent' and v_rule is not null then
    update public.comment_rules set sent_count = sent_count + 1, last_sent_at = now() where id = v_rule;
  end if;
end $$;
revoke all on function public.finish_auto_reply(uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_auto_reply(uuid, text, text) to service_role;

-- Telegram: lo automático en camino, enviado o por revisar no avisa. Se agrega auto_state al final (para la nota de "falló").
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
    c.auto_state
  from public.post_comments c
  join public.social_accounts a on a.id = c.social_account_id
  left join public.comment_posts p on p.social_account_id = c.social_account_id and p.external_post_id = c.external_post_id and p.is_ad
  where c.notified_at is null and not c.is_own
    and (c.auto_state is null or c.auto_state in ('failed', 'cancelled'))
  order by a.network, a.external_id, c.external_comment_id, a.id
) p
where not exists (select 1 from public.notifications_sent n where n.kind = 'comment' and n.entity = p.entity and n.threshold = 0);

-- Bandeja: origen nuevo 'automaticas' (todo lo que pasó por una regla).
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
      when 'automaticas' then c.auto_state is not null
      else (p_origin = 'anuncios') = exists (
        select 1 from public.comment_posts p
        where p.social_account_id = c.social_account_id and p.external_post_id = c.external_post_id and p.is_ad
      )
    end
  order by c.commented_at desc
  limit p_limit
$$;
