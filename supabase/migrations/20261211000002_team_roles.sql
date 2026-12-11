-- supabase/migrations/20261211000002_team_roles.sql
-- Roles globales del equipo (con miras a extender a permisos por marca más adelante):
-- - admin: acceso total (publicar, aprobar, pautas, conexiones, reglas y equipo)
-- - community: borradores, enviar a aprobación, calendario, estadísticas y bandeja (sin pautas, conexiones, equipo ni aprobar/publicar directo)
-- - pautas: solo sección de Pautas y reportes trimestrales (PDF / CSV)

alter table public.allowed_emails
  add column if not exists role text not null default 'admin'
  check (role in ('admin', 'community', 'pautas'));

create or replace function public.team_role_of(p_user_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select a.role
  from auth.users u
  join public.allowed_emails a on lower(a.email) = lower(u.email)
  where u.id = p_user_id
  limit 1
$$;

create or replace function public.team_role() returns text
language sql stable security definer set search_path = ''
as $$
  select public.team_role_of(auth.uid())
$$;

create or replace function public.is_team_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.team_role() = 'admin', false)
$$;

create or replace function public.require_team_admin() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_team_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
end $$;

revoke all on function public.team_role_of(uuid), public.team_role(), public.is_team_admin(), public.require_team_admin() from public, anon;
grant execute on function public.team_role(), public.is_team_admin(), public.require_team_admin() to authenticated, service_role;
grant execute on function public.team_role_of(uuid) to service_role;

-- Equipo: listar con rol, dar acceso con rol, cambiar rol y quitar acceso (solo admin modifica).
drop function if exists public.list_team();
create function public.list_team() returns table (email text, display_name text, joined boolean, role text)
language sql stable security definer set search_path = ''
as $$
  select
    a.email,
    coalesce(p.display_name, split_part(a.email, '@', 1)),
    exists (select 1 from auth.users u where lower(u.email) = a.email and u.email_confirmed_at is not null),
    a.role
  from public.allowed_emails a
  left join public.team_profiles p on p.email = a.email
  where public.is_team_member()
  order by 2
$$;

drop function if exists public.add_team_member(text, text);
create function public.add_team_member(p_email text, p_name text default '', p_role text default 'community') returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_role text := coalesce(nullif(trim(p_role), ''), 'community');
begin
  perform public.require_team_admin();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if v_role not in ('admin', 'community', 'pautas') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  insert into public.allowed_emails (email, role) values (v_email, v_role)
    on conflict (email) do update set role = excluded.role;
  insert into public.team_profiles (email, display_name)
    values (v_email, left(coalesce(nullif(trim(p_name), ''), split_part(v_email, '@', 1)), 60))
    on conflict (email) do update set display_name = excluded.display_name;
end $$;

create or replace function public.set_team_member_role(p_email text, p_role text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
begin
  perform public.require_team_admin();
  if p_role not in ('admin', 'community', 'pautas') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  if v_email = (select lower(email) from auth.users where id = auth.uid()) and p_role <> 'admin' then
    raise exception 'cannot_demote_self' using errcode = '42501';
  end if;
  update public.allowed_emails set role = p_role where email = v_email;
  if not found then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;
end $$;

create or replace function public.remove_team_member(p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_admin();
  if lower(trim(p_email)) = (select lower(email) from auth.users where id = auth.uid()) then
    raise exception 'cannot_remove_self' using errcode = '42501';
  end if;
  delete from public.allowed_emails where email = lower(trim(p_email));
end $$;

revoke all on function public.list_team(), public.add_team_member(text, text, text), public.set_team_member_role(text, text), public.remove_team_member(text) from public, anon;
grant execute on function public.list_team(), public.add_team_member(text, text, text), public.set_team_member_role(text, text), public.remove_team_member(text) to authenticated, service_role;

-- Publicaciones: community siempre manda a aprobación (pending_approval); solo admin aprueba o programa directo.
create or replace function public.schedule_post_as(p_post_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_post public.posts;
  v_auto boolean;
  v_role text;
begin
  perform public.require_team_user(p_actor);
  v_role := public.team_role_of(p_actor);
  if v_role = 'pautas' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_post from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.post_targets where post_id = p_post_id for update;
  if v_post.scheduled_at is null or v_post.scheduled_at <= now() then
    raise exception 'scheduled_at_in_past' using errcode = '22023';
  end if;
  if not exists (select 1 from public.post_targets where post_id = p_post_id) then
    raise exception 'post_without_targets' using errcode = '22023';
  end if;
  perform public.assert_post_editable(p_post_id);
  perform public.assert_post_publishable(p_post_id);

  select auto_approve_claude into v_auto from public.brands where id = v_post.brand_id;
  if (v_post.source = 'claude' and not v_auto) or v_role <> 'admin' then
    update public.post_targets
      set status = 'pending_approval', next_attempt_at = null, attempts = 0, claim_count = 0,
          lease_token = null, retry_requested_at = null, last_error = null, checkpoint = null, committed_at = null
      where post_id = p_post_id;
    update public.posts set approved_by = null, approved_at = null where id = p_post_id;
  else
    update public.post_targets t
      set status = 'scheduled', attempts = 0, claim_count = 0, lease_token = null,
          retry_requested_at = null, last_error = null, checkpoint = null, committed_at = null,
          next_attempt_at = case when a.network = 'youtube' then now() else v_post.scheduled_at end
      from public.social_accounts a
      where a.id = t.social_account_id and t.post_id = p_post_id;
  end if;
end $$;

create or replace function public.approve_post_as(p_post_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_post public.posts;
begin
  perform public.require_team_user(p_actor);
  if public.team_role_of(p_actor) <> 'admin' then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  select * into v_post from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.post_targets where post_id = p_post_id for update;
  if v_post.scheduled_at is null or v_post.scheduled_at <= now() then
    raise exception 'scheduled_at_in_past' using errcode = '22023';
  end if;
  perform public.assert_post_publishable(p_post_id);
  update public.post_targets t
    set status = 'scheduled',
        next_attempt_at = case when a.network = 'youtube' then now() else v_post.scheduled_at end
    from public.social_accounts a
    where a.id = t.social_account_id and t.post_id = p_post_id and t.status = 'pending_approval';
  if not found then
    raise exception 'nothing_to_approve' using errcode = '22023';
  end if;
  update public.posts set approved_by = p_actor, approved_at = now() where id = p_post_id;
end $$;

-- Pautas: solo admin y rol pautas pueden leer o modificar (community no ve precios ni comisiones).
drop policy if exists pautas_team_read on public.pautas;
create policy pautas_team_read on public.pautas for select to authenticated
  using (public.team_role() in ('admin', 'pautas'));

drop policy if exists pautas_team_write on public.pautas;
create policy pautas_team_write on public.pautas for all to authenticated
  using (public.team_role() in ('admin', 'pautas') and brand_id is not null)
  with check (public.team_role() in ('admin', 'pautas') and brand_id is not null);

drop policy if exists pauta_campaigns_team on public.pauta_campaigns;
create policy pauta_campaigns_team on public.pauta_campaigns for all to authenticated
  using (public.team_role() in ('admin', 'pautas'))
  with check (public.team_role() in ('admin', 'pautas'));
