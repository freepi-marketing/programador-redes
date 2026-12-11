-- supabase/migrations/20261211000001_fuzzy_keyword_match.sql
-- Emparejamiento tolerante de palabras clave en comentarios e Historias:
-- 1. Normalización Unicode NFKC (fuentes estilizadas de Instagram como 𝐕𝐞𝐫𝐚𝐧𝐨 / 𝓥𝓮𝓻𝓪𝓷𝓸).
-- 2. Letras estiradas (3+ repetidas en normalización y 2+ al comparar palabras de 4+ letras).
-- 3. Sustituciones numéricas tipo leetspeak en palabras mezcladas con dígitos (v3ran0, inf0, pr3ci0).
-- 4. Hasta 1 error de dedo (inserción, borrado, sustitución o intercambio de 2 letras vecinas) en palabras de 5+ letras.

create extension if not exists fuzzystrmatch with schema extensions;

create or replace function public.normalize_comment_text(p_text text) returns text
language sql immutable set search_path = ''
as $$
  select btrim(
    regexp_replace(
      regexp_replace(
        lower(extensions.unaccent('extensions.unaccent'::regdictionary, normalize(coalesce(p_text, ''), NFKC))),
        '[^[:alnum:]]+',
        ' ',
        'g'
      ),
      '(.)\1{2,}',
      '\1',
      'g'
    )
  )
$$;

-- Compara una palabra normalizada del comentario contra una palabra clave normalizada.
create or replace function public.comment_word_matches(p_token text, p_keyword text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  v_token text := p_token;
  v_klen integer := char_length(p_keyword);
  v_tlen integer;
  v_i integer;
begin
  if v_token = p_keyword then return true; end if;
  -- Sustituciones numéricas comunes solo si el token mezcla letras y dígitos (no tocar años/números puros).
  if v_token ~ '[a-z]' and v_token ~ '[0-9]' then
    v_token := translate(v_token, '0134578', 'oieastb');
    if v_token = p_keyword then return true; end if;
  end if;
  v_tlen := char_length(v_token);
  -- Letras estiradas (ej. infoo -> info, veranoo -> verano) para palabras >= 4 letras.
  if v_klen >= 4 and v_tlen > v_klen
     and regexp_replace(v_token, '(.)\1+', '\1', 'g') = regexp_replace(p_keyword, '(.)\1+', '\1', 'g') then
    return true;
  end if;
  -- Hasta 1 error de dedo en palabras >= 5 letras (inserción, borrado o sustitución).
  if v_klen >= 5 and abs(v_tlen - v_klen) <= 1 then
    if extensions.levenshtein_less_equal(v_token, p_keyword, 1) <= 1 then
      return true;
    end if;
    -- Intercambio de 2 letras vecinas (ej. vernao -> verano, baording -> boarding).
    if v_tlen = v_klen and extensions.levenshtein_less_equal(v_token, p_keyword, 2) = 2 then
      for v_i in 1 .. v_klen - 1 loop
        if overlay(v_token placing substr(v_token, v_i + 1, 1) || substr(v_token, v_i, 1) from v_i for 2) = p_keyword then
          return true;
        end if;
      end loop;
    end if;
  end if;
  return false;
end $$;

-- Compara texto ya normalizado contra una palabra o frase clave normalizada.
create or replace function public.comment_matches_keyword(p_norm_text text, p_keyword text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  v_tokens text[];
  v_kwords text[];
  v_tcount integer;
  v_kcount integer;
  v_i integer;
  v_j integer;
  v_ok boolean;
begin
  if p_norm_text = '' or p_keyword = '' then return false; end if;
  -- Ruta rápida: coincidencia exacta de palabra o frase completa.
  if position(' ' || p_keyword || ' ' in ' ' || p_norm_text || ' ') > 0 then
    return true;
  end if;
  v_tokens := string_to_array(p_norm_text, ' ');
  v_kwords := string_to_array(p_keyword, ' ');
  v_tcount := coalesce(cardinality(v_tokens), 0);
  v_kcount := coalesce(cardinality(v_kwords), 0);
  if v_tcount < v_kcount or v_kcount = 0 then return false; end if;

  for v_i in 1 .. (v_tcount - v_kcount + 1) loop
    v_ok := true;
    for v_j in 1 .. v_kcount loop
      if not public.comment_word_matches(v_tokens[v_i + v_j - 1], v_kwords[v_j]) then
        v_ok := false;
        exit;
      end if;
    end loop;
    if v_ok then return true; end if;
  end loop;
  return false;
end $$;

revoke all on function public.comment_word_matches(text, text), public.comment_matches_keyword(text, text) from public, anon;
grant execute on function public.comment_word_matches(text, text), public.comment_matches_keyword(text, text) to authenticated, service_role;

create or replace function public.match_comment_rule(
  p_brand_id uuid, p_network text, p_is_ad boolean, p_post_key text, p_text text, p_at timestamptz, p_preview boolean default false
) returns table (rule_id uuid, reason text)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_enabled boolean;
  v_block text[];
  v_norm text := public.normalize_comment_text(p_text);
  v_word text;
begin
  select b.auto_replies_enabled, b.auto_reply_block_words into v_enabled, v_block from public.brands b where b.id = p_brand_id;
  if not found then return query select null::uuid, 'no_brand'::text; return; end if;
  if not v_enabled and not p_preview then return query select null::uuid, 'off'::text; return; end if;
  foreach v_word in array v_block loop
    if public.comment_matches_keyword(v_norm, v_word) then return query select null::uuid, 'blocked:' || v_word; return; end if;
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
      and exists (select 1 from unnest(r.keywords) k where public.comment_matches_keyword(v_norm, k))
    order by r.position, r.created_at
    limit 1;
  if not found then return query select null::uuid, 'no_match'::text; end if;
end $$;

create or replace function public.match_ig_story_rule(
  p_brand_id uuid, p_trigger_type text, p_text text, p_at timestamptz, p_preview boolean default false
) returns table (rule_id uuid, reason text)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_enabled boolean;
  v_block text[];
  v_norm text := public.normalize_comment_text(p_text);
  v_word text;
begin
  select b.auto_replies_enabled, b.auto_reply_block_words into v_enabled, v_block from public.brands b where b.id = p_brand_id;
  if not found then return query select null::uuid, 'no_brand'::text; return; end if;
  if not v_enabled and not p_preview then return query select null::uuid, 'off'::text; return; end if;
  if p_trigger_type = 'story_reply' then
    foreach v_word in array v_block loop
      if public.comment_matches_keyword(v_norm, v_word) then return query select null::uuid, 'blocked:' || v_word; return; end if;
    end loop;
  end if;
  return query
    select r.id, 'match'::text
    from public.ig_story_rules r
    where r.brand_id = p_brand_id
      and r.trigger_type = p_trigger_type
      and (p_preview or (r.enabled and r.enabled_at <= p_at))
      and (r.keywords is null or exists (select 1 from unnest(r.keywords) k where public.comment_matches_keyword(v_norm, k)))
    order by r.position, r.created_at
    limit 1;
  if not found then return query select null::uuid, 'no_match'::text; end if;
end $$;
