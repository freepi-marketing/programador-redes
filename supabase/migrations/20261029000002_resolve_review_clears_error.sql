-- "Sí salió" limpia el último error: un destino publicado no debe mostrarlo.
create or replace function public.resolve_review_as(
  p_target_id uuid, p_actor uuid, p_published boolean, p_permalink text default null, p_external_id text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_user(p_actor);
  if p_published then
    update public.post_targets
      set status = 'published', permalink = coalesce(p_permalink, permalink), external_id = coalesce(p_external_id, external_id),
          published_at = coalesce(published_at, now()), lease_token = null, next_attempt_at = null, last_error = null
      where id = p_target_id and status = 'needs_review';
  else
    update public.post_targets
      set status = 'failed', committed_at = null, checkpoint = null, lease_token = null, next_attempt_at = null,
          last_error = 'Se confirmó que no se publicó; puedes reintentar.'
      where id = p_target_id and status = 'needs_review';
  end if;
  if not found then
    raise exception 'target_not_in_review' using errcode = '22023';
  end if;
end $$;

revoke all on function public.resolve_review_as(uuid, uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.resolve_review_as(uuid, uuid, boolean, text, text) to service_role;
