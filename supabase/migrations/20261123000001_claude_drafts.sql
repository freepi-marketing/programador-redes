-- Registro de lo que cambia Claude por el MCP. Sin llave hacia publicaciones: sobrevive a la papelera.
create table public.claude_actions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  user_email text not null default coalesce(auth.jwt() ->> 'email', ''),
  client_id text,
  tool text not null check (char_length(tool) between 1 and 80),
  brand_id uuid references public.brands (id) on delete set null,
  entity text check (char_length(entity) <= 200),
  args jsonb not null default '{}'::jsonb,
  result text not null check (result in ('ok', 'error', 'rejected')),
  error text check (char_length(error) <= 1000),
  created_at timestamptz not null default now()
);
create index claude_actions_created_idx on public.claude_actions (created_at desc);
alter table public.claude_actions enable row level security;
create policy claude_actions_team_read on public.claude_actions for select to authenticated using (public.is_team_member());
create policy claude_actions_own_insert on public.claude_actions for insert to authenticated
  with check (public.is_team_member() and user_id = auth.uid());
grant select on public.claude_actions to authenticated;
grant insert (client_id, tool, brand_id, entity, args, result, error) on public.claude_actions to authenticated;
grant all on public.claude_actions to service_role;

-- Borrador hecho o editado por Claude: el mismo guardado del panel, marcado como de Claude.
-- Al programarse quedará "por aprobar" salvo que la marca auto-apruebe.
create function public.save_claude_draft(
  p_brand_id uuid,
  p_base_caption text,
  p_targets jsonb,
  p_scheduled_at timestamptz default null,
  p_post_id uuid default null,
  p_title text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_post_id uuid;
begin
  perform public.require_team_member();
  if p_post_id is not null and exists (select 1 from public.post_targets where post_id = p_post_id and status <> 'draft') then
    raise exception 'not_a_draft' using errcode = 'P0001';
  end if;
  v_post_id := public.save_post_draft(p_brand_id, p_base_caption, p_targets, p_scheduled_at, p_post_id);
  update public.posts
    set source = 'claude', title = coalesce(nullif(trim(p_title), ''), title)
    where id = v_post_id;
  return v_post_id;
end $$;
revoke all on function public.save_claude_draft(uuid, text, jsonb, timestamptz, uuid, text) from public, anon;
grant execute on function public.save_claude_draft(uuid, text, jsonb, timestamptz, uuid, text) to authenticated, service_role;

-- Cambiar la fecha de un borrador (nada programado ni publicado).
create function public.move_draft(p_post_id uuid, p_scheduled_at timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  perform 1 from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.post_targets where post_id = p_post_id and status <> 'draft') then
    raise exception 'not_a_draft' using errcode = 'P0001';
  end if;
  update public.posts set scheduled_at = p_scheduled_at where id = p_post_id;
end $$;
revoke all on function public.move_draft(uuid, timestamptz) from public, anon;
grant execute on function public.move_draft(uuid, timestamptz) to authenticated, service_role;
