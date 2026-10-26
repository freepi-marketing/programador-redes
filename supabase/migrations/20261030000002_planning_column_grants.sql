-- El equipo no escribe created_by ni las fechas de control: created_by siempre es quien crea (auth.uid()).
revoke insert, update on public.campaigns, public.activities, public.ad_plans from authenticated;
grant insert (brand_id, name, objective, starts_on, ends_on, budget_mxn, status, color, notes),
  update (brand_id, name, objective, starts_on, ends_on, budget_mxn, status, color, notes)
  on public.campaigns to authenticated;
grant insert (brand_id, campaign_id, kind, title, starts_at, ends_at, all_day, recurrence, recurrence_until, location, color, assignees, notes),
  update (brand_id, campaign_id, kind, title, starts_at, ends_at, all_day, recurrence, recurrence_until, location, color, assignees, notes)
  on public.activities to authenticated;
grant insert (brand_id, campaign_id, name, objective, budget_type, budget_mxn, starts_on, ends_on, status, ads_manager_url, meta_campaign_id, notes),
  update (brand_id, campaign_id, name, objective, budget_type, budget_mxn, starts_on, ends_on, status, ads_manager_url, meta_campaign_id, notes)
  on public.ad_plans to authenticated;

-- Un correo con parte local de más de 60 caracteres ya no rompe el nombre por defecto.
create or replace function public.add_team_member(p_email text, p_name text default '') returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
begin
  perform public.require_team_member();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  insert into public.allowed_emails (email) values (v_email) on conflict do nothing;
  insert into public.team_profiles (email, display_name)
    values (v_email, left(coalesce(nullif(trim(p_name), ''), split_part(v_email, '@', 1)), 60))
    on conflict (email) do update set display_name = excluded.display_name;
end $$;
