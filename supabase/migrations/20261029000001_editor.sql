-- Guarda una publicación completa (texto, hora, destinos y medios) en una sola transacción.
-- Al editar, reemplaza destinos y medios; solo si la publicación es editable (ningún destino en curso, publicado o en revisión).
create function public.save_post_draft(
  p_brand_id uuid,
  p_base_caption text,
  p_targets jsonb,
  p_scheduled_at timestamptz default null,
  p_post_id uuid default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_post_id uuid;
  v_target jsonb;
  v_target_id uuid;
  v_media jsonb;
  v_position integer;
begin
  perform public.require_team_member();
  if p_post_id is null then
    insert into public.posts (brand_id, base_caption, scheduled_at, created_by)
      values (p_brand_id, coalesce(p_base_caption, ''), p_scheduled_at, auth.uid())
      returning id into v_post_id;
  else
    select id into v_post_id from public.posts where id = p_post_id and brand_id = p_brand_id for update;
    if not found then
      raise exception 'post_not_found' using errcode = 'P0002';
    end if;
    perform 1 from public.post_targets where post_id = v_post_id for update;
    perform public.assert_post_editable(v_post_id);
    update public.posts set base_caption = coalesce(p_base_caption, ''), scheduled_at = p_scheduled_at where id = v_post_id;
    delete from public.post_targets where post_id = v_post_id;
  end if;

  for v_target in select value from jsonb_array_elements(coalesce(p_targets, '[]'::jsonb)) loop
    insert into public.post_targets (post_id, brand_id, social_account_id, format, caption_override, options)
      values (
        v_post_id, p_brand_id, (v_target ->> 'social_account_id')::uuid, (v_target ->> 'format')::public.target_format,
        nullif(v_target ->> 'caption_override', ''), coalesce(v_target -> 'options', '{}'::jsonb)
      )
      returning id into v_target_id;
    v_position := 0;
    for v_media in select value from jsonb_array_elements(coalesce(v_target -> 'media_ids', '[]'::jsonb)) loop
      insert into public.post_target_media (post_target_id, brand_id, media_asset_id, position)
        values (v_target_id, p_brand_id, (v_media #>> '{}')::uuid, v_position);
      v_position := v_position + 1;
    end loop;
  end loop;
  return v_post_id;
end $$;
revoke all on function public.save_post_draft(uuid, text, jsonb, timestamptz, uuid) from public, anon;
grant execute on function public.save_post_draft(uuid, text, jsonb, timestamptz, uuid) to authenticated, service_role;

-- La zona horaria de la marca debe existir para Postgres (las RPCs calculan horas con ella).
create function public.validate_brand_timezone() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'invalid_timezone' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger brands_validate_timezone before insert or update of timezone on public.brands
  for each row execute function public.validate_brand_timezone();
