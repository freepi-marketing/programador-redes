-- supabase/migrations/20261204000001_comment_rules.sql
-- Respuestas automáticas: reglas por marca y columnas para seguir cada respuesta.
create extension if not exists unaccent with schema extensions;

-- Minúsculas, sin acentos, todo lo que no es letra o número es espacio, espacios colapsados.
-- Con el diccionario explícito: con search_path vacío, unaccent(text) no lo encuentra.
create function public.normalize_comment_text(p_text text) returns text
language sql stable set search_path = ''
as $$
  select btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p_text, ''))), '[^[:alnum:]]+', ' ', 'g'))
$$;

-- Normaliza una lista: sin vacíos ni repetidos, en el orden en que llegaron.
create function public.normalize_comment_words(p_words text[]) returns text[]
language sql stable set search_path = ''
as $$
  select coalesce(array_agg(s.w order by s.first), '{}')
  from (
    select public.normalize_comment_text(u.x) as w, min(u.o) as first
    from unnest(coalesce(p_words, '{}')) with ordinality as u(x, o)
    group by 1
  ) s
  where s.w <> ''
$$;
grant execute on function public.normalize_comment_text(text), public.normalize_comment_words(text[]) to authenticated, service_role;

alter table public.brands
  add column auto_replies_enabled boolean not null default false,
  add column auto_reply_block_words text[] not null default '{}' check (cardinality(auto_reply_block_words) <= 100);
grant update (auto_replies_enabled, auto_reply_block_words) on public.brands to authenticated;

create function public.brands_normalize_block_words() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.auto_reply_block_words := public.normalize_comment_words(new.auto_reply_block_words);
  return new;
end $$;
create trigger brands_normalize_block_words before insert or update of auto_reply_block_words on public.brands
  for each row execute function public.brands_normalize_block_words();

create table public.comment_rules (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  -- Gana la menor.
  position integer not null default 0,
  keywords text[] not null check (cardinality(keywords) between 1 and 30),
  replies text[] not null check (cardinality(replies) between 1 and 5),
  -- null = todas.
  networks text[] check (networks is null or (cardinality(networks) >= 1 and networks <@ array['instagram', 'facebook', 'tiktok'])),
  origin text not null default 'todos' check (origin in ('todos', 'organico', 'anuncios')),
  -- null = todas; cada una 'social_account_id|external_post_id'.
  post_keys text[] check (post_keys is null or cardinality(post_keys) between 1 and 50),
  max_length integer check (max_length is null or max_length between 1 and 8000),
  enabled boolean not null default false,
  -- Solo responde comentarios de después de activarla.
  enabled_at timestamptz,
  next_reply integer not null default 0,
  sent_count integer not null default 0,
  last_sent_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index comment_rules_brand on public.comment_rules (brand_id, position);

-- Valida al crear o al cambiar palabras, respuestas o redes. Avanzar contadores no valida:
-- si después se conecta una red con límite menor, la sincronización no se rompe (el envío falla y avisa).
create function public.comment_rules_validate() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_limit integer;
  v_reply text;
begin
  if tg_op = 'INSERT' or new.keywords is distinct from old.keywords or new.replies is distinct from old.replies
     or new.networks is distinct from old.networks or new.name is distinct from old.name then
    new.name := btrim(new.name);
    new.keywords := public.normalize_comment_words(new.keywords);
    if cardinality(new.keywords) = 0 then raise exception 'rule_no_keywords' using errcode = 'P0001'; end if;
    new.replies := array(select btrim(r) from unnest(new.replies) r where btrim(r) <> '');
    if cardinality(new.replies) = 0 then raise exception 'rule_no_replies' using errcode = 'P0001'; end if;
    -- Mismos límites que COMMENT_TEXT_LIMIT en @programador/publishers/rules.
    select min(case n when 'tiktok' then 150 when 'instagram' then 2200 else 8000 end) into v_limit
    from unnest(coalesce(new.networks, (
      select array_agg(distinct a.network::text) from public.social_accounts a
      where a.brand_id = new.brand_id and a.network::text in ('instagram', 'facebook', 'tiktok')
    ), array['instagram'])) as n;
    foreach v_reply in array new.replies loop
      if char_length(v_reply) > v_limit then raise exception 'rule_reply_too_long:%', v_limit using errcode = 'P0001'; end if;
    end loop;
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
create trigger comment_rules_validate before insert or update on public.comment_rules
  for each row execute function public.comment_rules_validate();

alter table public.comment_rules enable row level security;
create policy comment_rules_team on public.comment_rules for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());
grant select, delete on public.comment_rules to authenticated;
grant insert (brand_id, name, keywords, replies, networks, origin, post_keys, max_length, enabled) on public.comment_rules to authenticated;
grant update (name, keywords, replies, networks, origin, post_keys, max_length, enabled, position) on public.comment_rules to authenticated;
grant all on public.comment_rules to service_role;

-- Sube o baja una regla intercambiando su lugar con la vecina. Con RLS de quien llama.
create function public.move_comment_rule(p_rule_id uuid, p_up boolean) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  r public.comment_rules;
  n public.comment_rules;
begin
  select * into r from public.comment_rules where id = p_rule_id for update;
  if not found then raise exception 'rule_not_found' using errcode = 'P0002'; end if;
  if p_up then
    select * into n from public.comment_rules x
    where x.brand_id = r.brand_id and (x.position, x.created_at) < (r.position, r.created_at)
    order by x.position desc, x.created_at desc limit 1 for update;
  else
    select * into n from public.comment_rules x
    where x.brand_id = r.brand_id and (x.position, x.created_at) > (r.position, r.created_at)
    order by x.position, x.created_at limit 1 for update;
  end if;
  if not found then return; end if;
  update public.comment_rules set position = n.position where id = r.id;
  update public.comment_rules set position = r.position where id = n.id;
end $$;
revoke all on function public.move_comment_rule(uuid, boolean) from public, anon;
grant execute on function public.move_comment_rule(uuid, boolean) to authenticated;

alter table public.post_comments
  add column auto_rule_id uuid references public.comment_rules (id) on delete set null,
  add column auto_state text check (auto_state in ('queued', 'sending', 'sent', 'failed', 'cancelled', 'verify')),
  add column auto_reply_text text,
  add column auto_error text,
  add column auto_queued_at timestamptz,
  -- Cuándo lo tomó el worker: si se queda en 'sending' (reinicio a mitad del envío) pasa a 'verify'.
  add column auto_claimed_at timestamptz;
create index post_comments_auto_queue on public.post_comments (auto_queued_at) where auto_state in ('queued', 'sending');
