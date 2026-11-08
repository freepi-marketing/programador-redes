-- Quitar a alguien del equipo también lo quita como responsable de las actividades.
-- (Los pendientes ya lo hacen solos: su responsable es una llave con "on delete set null".)

create or replace function public.remove_team_member(p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
begin
  perform public.require_team_member();
  if v_email = (select lower(email) from auth.users where id = auth.uid()) then
    raise exception 'cannot_remove_self' using errcode = '42501';
  end if;
  update public.activities set assignees = array(select x from unnest(assignees) x where lower(x) <> v_email)
  where exists (select 1 from unnest(assignees) x where lower(x) = v_email);
  delete from public.allowed_emails where email = v_email;
end $$;

-- Los que ya se habían quitado antes.
update public.activities a
set assignees = array(select x from unnest(a.assignees) x where lower(x) in (select email from public.allowed_emails))
where exists (select 1 from unnest(a.assignees) x where lower(x) not in (select email from public.allowed_emails));
