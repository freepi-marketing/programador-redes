-- supabase/migrations/20261204000002_comment_auto_match.sql
-- Qué regla respondería un comentario. La usan el disparador y la caja de prueba del panel.
-- p_preview (caja de prueba): ignora el interruptor de la marca, incluye pausadas y no mira enabled_at.
create function public.match_comment_rule(
  p_brand_id uuid, p_network text, p_is_ad boolean, p_post_key text, p_text text, p_at timestamptz, p_preview boolean default false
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
  foreach v_word in array v_block loop
    if position(' ' || v_word || ' ' in v_text) > 0 then return query select null::uuid, 'blocked:' || v_word; return; end if;
  end loop;
  return query
    select r.id, 'match'::text
    from public.comment_rules r
    where r.brand_id = p_brand_id
      and (p_preview or (r.enabled and r.enabled_at <= p_at))
      and (r.networks is null or p_network = any (r.networks))
      and (r.origin = 'todos' or (r.origin = 'anuncios') = p_is_ad)
      and (r.post_keys is null or p_post_key = any (r.post_keys))
      and (r.max_length is null or char_length(btrim(p_text)) <= r.max_length)
      and exists (select 1 from unnest(r.keywords) k where position(' ' || k || ' ' in v_text) > 0)
    order by r.position, r.created_at
    limit 1;
  if not found then return query select null::uuid, 'no_match'::text; end if;
end $$;
revoke all on function public.match_comment_rule(uuid, text, boolean, text, text, timestamptz, boolean) from public, anon;
grant execute on function public.match_comment_rule(uuid, text, boolean, text, text, timestamptz, boolean) to authenticated, service_role;

-- Encola la respuesta al guardar un comentario nuevo de alguien más. Nunca rompe la sincronización:
-- si algo falla, el comentario entra como siempre (sin respuesta automática).
create function public.post_comments_auto_reply() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_network text;
  v_is_ad boolean;
  v_rule uuid;
  v_replies text[];
  v_n integer;
  v_text text;
begin
  if new.is_own or new.status <> 'new' or new.auto_state is not null then return new; end if;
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
    update public.comment_rules set next_reply = next_reply + 1 where id = v_rule returning replies, next_reply - 1 into v_replies, v_n;
    v_text := v_replies[(v_n % cardinality(v_replies)) + 1];
    v_text := btrim(regexp_replace(replace(v_text, '{nombre}', coalesce(new.author_name, '')), '[ \t]{2,}', ' ', 'g'));
    new.auto_rule_id := v_rule;
    new.auto_state := 'queued';
    new.auto_queued_at := now();
    new.auto_reply_text := v_text;
  exception when others then
    raise warning 'post_comments_auto_reply: % (%)', sqlerrm, sqlstate;
  end;
  return new;
end $$;
create trigger post_comments_auto_reply before insert on public.post_comments
  for each row execute function public.post_comments_auto_reply();
