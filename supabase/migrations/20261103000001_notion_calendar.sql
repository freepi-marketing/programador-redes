-- Traer de Notion: piezas del calendario como borradores. Notion nunca se escribe.
alter table public.brands
  add column notion_calendar_id text check (notion_calendar_id ~ '^[0-9a-f-]{32,36}$');

-- El equipo lee el calendario ligado, pero solo se cambia con SQL o service role.
revoke insert, update on public.brands from authenticated;
grant insert (name, logo_path, color, timezone, auto_approve_claude),
  update (name, logo_path, color, timezone, auto_approve_claude)
  on public.brands to authenticated;

-- Las concesiones por columna de posts no incluyen estas: solo las escribe import_notion_draft.
alter table public.posts
  add column title text check (char_length(title) <= 500),
  add column notion_page_id text,
  add column notion_synced_at timestamptz,
  add constraint posts_brand_notion_page_key unique (brand_id, notion_page_id);

-- Crea o actualiza el borrador de una pieza. Devuelve created, updated, unchanged, edited o not_draft.
create function public.import_notion_draft(
  p_brand_id uuid,
  p_notion_page_id text,
  p_title text,
  p_base_caption text,
  p_targets jsonb,
  p_scheduled_at timestamptz
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_post public.posts;
  v_post_id uuid;
begin
  perform public.require_team_member();
  select * into v_post from public.posts
    where brand_id = p_brand_id and notion_page_id = p_notion_page_id for update;

  if not found then
    begin
      v_post_id := public.save_post_draft(p_brand_id, p_base_caption, p_targets, p_scheduled_at, null);
      update public.posts set title = p_title, notion_page_id = p_notion_page_id, notion_synced_at = now()
        where id = v_post_id;
      return 'created';
    exception when unique_violation then
      -- Otro clic importó la misma pieza al mismo tiempo.
      return 'unchanged';
    end;
  end if;

  perform 1 from public.post_targets where post_id = v_post.id for update;
  if exists (select 1 from public.post_targets where post_id = v_post.id and status <> 'draft') then
    return 'not_draft';
  end if;
  if v_post.updated_at > v_post.notion_synced_at then
    return 'edited';
  end if;

  if v_post.title is not distinct from p_title
    and v_post.base_caption = coalesce(p_base_caption, '')
    and v_post.scheduled_at is not distinct from p_scheduled_at
    and not exists (
      (select t.social_account_id, t.format::text from public.post_targets t where t.post_id = v_post.id)
      except
      (select (e ->> 'social_account_id')::uuid, e ->> 'format' from jsonb_array_elements(coalesce(p_targets, '[]'::jsonb)) e)
    )
    and not exists (
      (select (e ->> 'social_account_id')::uuid, e ->> 'format' from jsonb_array_elements(coalesce(p_targets, '[]'::jsonb)) e)
      except
      (select t.social_account_id, t.format::text from public.post_targets t where t.post_id = v_post.id)
    )
  then
    return 'unchanged';
  end if;

  perform public.save_post_draft(p_brand_id, p_base_caption, p_targets, p_scheduled_at, v_post.id);
  update public.posts set title = p_title, notion_synced_at = now() where id = v_post.id;
  return 'updated';
end $$;
revoke all on function public.import_notion_draft(uuid, text, text, text, jsonb, timestamptz) from public, anon;
grant execute on function public.import_notion_draft(uuid, text, text, text, jsonb, timestamptz) to authenticated, service_role;
