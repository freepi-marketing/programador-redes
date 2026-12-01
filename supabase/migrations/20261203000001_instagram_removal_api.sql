-- Etapa 0d, tarea 13: borrar en Instagram por API, probado en producción el 2026-12-01 (reel de @freeleadscrm)
-- con el permiso instagram_manage_contents. Solo por el camino de la página de Facebook: las cuentas con login
-- directo de Instagram (meta.login = 'instagram') siguen en manual.

create or replace function public.removal_mode(p_network text) returns text
language sql immutable set search_path = ''
as $$
  select case when p_network in ('facebook', 'linkedin', 'instagram') then 'api' else 'manual' end;
$$;

-- El modo de una cuenta concreta: igual que removal_mode, salvo Instagram con login directo.
create function public.account_removal_mode(p_account_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when a.network = 'instagram' and a.meta ->> 'login' = 'instagram' then 'manual'
    else public.removal_mode(a.network::text)
  end
  from public.social_accounts a where a.id = p_account_id;
$$;
revoke all on function public.account_removal_mode(uuid) from public, anon, authenticated;
grant execute on function public.account_removal_mode(uuid) to service_role;

create or replace function public.request_target_removal_as(p_target_id uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t public.post_targets;
  v_network text;
  v_mode text;
begin
  select * into t from public.post_targets where id = p_target_id for update;
  if not found then
    raise exception 'target_not_found' using errcode = 'P0002';
  end if;
  if t.status <> 'published' then
    raise exception 'target_not_published' using errcode = 'P0001';
  end if;
  select network::text into v_network from public.social_accounts where id = t.social_account_id;
  v_mode := case when t.external_id is null then 'manual' else public.account_removal_mode(t.social_account_id) end;
  if v_mode = 'api' then
    update public.post_targets
      set status = 'removing', removal_attempts = 0, next_attempt_at = null, last_error = null, removal_requested_by = p_actor
      where id = p_target_id;
  end if;
  return jsonb_build_object('target_id', t.id, 'network', v_network, 'mode', v_mode, 'permalink', t.permalink);
end $$;
revoke all on function public.request_target_removal_as(uuid, uuid) from public, anon, authenticated;
grant execute on function public.request_target_removal_as(uuid, uuid) to service_role;
