-- resolve_review acepta el id externo de la publicación (lo encuentra una persona al revisar la red).
-- La firma cambia, así que se reemplazan las funciones.
drop function public.resolve_review(uuid, boolean, text);
drop function public.resolve_review_as(uuid, uuid, boolean, text);

create function public.resolve_review_as(
  p_target_id uuid, p_actor uuid, p_published boolean, p_permalink text default null, p_external_id text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_user(p_actor);
  if p_published then
    update public.post_targets
      set status = 'published', permalink = coalesce(p_permalink, permalink), external_id = coalesce(p_external_id, external_id),
          published_at = coalesce(published_at, now()), lease_token = null, next_attempt_at = null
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

create function public.resolve_review(
  p_target_id uuid, p_published boolean, p_permalink text default null, p_external_id text default null
) returns void
language plpgsql security definer set search_path = ''
as $$ begin perform public.resolve_review_as(p_target_id, auth.uid(), p_published, p_permalink, p_external_id); end $$;

revoke all on function public.resolve_review_as(uuid, uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.resolve_review_as(uuid, uuid, boolean, text, text) to service_role;

revoke all on function public.resolve_review(uuid, boolean, text, text) from public, anon;
grant execute on function public.resolve_review(uuid, boolean, text, text) to authenticated, service_role;
