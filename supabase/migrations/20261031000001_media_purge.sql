-- Archivos ya publicados cuyo original se borró de R2 para ahorrar espacio (la miniatura se queda).
alter table public.media_assets add column purged_at timestamptz;

-- Espacio ocupado por marca: original + copia para publicar cuando es otro archivo. Respeta RLS.
create function public.media_storage_usage()
returns table (brand_id uuid, bytes bigint, files bigint)
language sql stable security invoker set search_path = ''
as $$
  select a.brand_id,
         coalesce(sum(a.size_bytes + case when a.publish_path is not null and a.publish_path <> a.storage_path then coalesce(a.publish_size_bytes, 0) else 0 end), 0)::bigint,
         count(*)
  from public.media_assets a
  where a.uploaded_at is not null and a.purged_at is null
  group by a.brand_id
$$;
revoke all on function public.media_storage_usage() from public, anon;
grant execute on function public.media_storage_usage() to authenticated, service_role;

-- Candidatos a archivar: publicados hace p_days días o más y sin ningún uso pendiente o reintentable.
create function public.purgeable_media(p_days integer, p_limit integer default 50)
returns table (id uuid, storage_path text, publish_path text)
language sql stable set search_path = ''
as $$
  select a.id, a.storage_path, a.publish_path
  from public.media_assets a
  join public.post_target_media m on m.media_asset_id = a.id
  join public.post_targets t on t.id = m.post_target_id
  where a.purged_at is null
  group by a.id
  having bool_or(t.status = 'published')
     and max(t.published_at) <= now() - make_interval(days => p_days)
     and not bool_or(t.status in ('draft', 'pending_approval', 'scheduled', 'publishing', 'failed', 'paused'))
  order by max(t.published_at)
  limit p_limit
$$;
revoke all on function public.purgeable_media(integer, integer) from public, anon, authenticated;
grant execute on function public.purgeable_media(integer, integer) to service_role;

-- Igual que en 20261027000001 más el rechazo de archivos archivados.
create or replace function public.assert_post_publishable(p_post_id uuid) returns void
language plpgsql stable set search_path = ''
as $$
begin
  if exists (
    select 1 from public.post_targets t
    join public.social_accounts a on a.id = t.social_account_id
    where t.post_id = p_post_id and a.status <> 'active'
  ) then
    raise exception 'account_not_active' using errcode = '22023', hint = 'Reconecta la cuenta antes de programar.';
  end if;
  if exists (
    select 1 from public.post_targets t
    join public.social_accounts a on a.id = t.social_account_id
    where t.post_id = p_post_id
      and not (a.network = 'facebook' and t.format = 'post')
      and not exists (select 1 from public.post_target_media m where m.post_target_id = t.id)
  ) then
    raise exception 'target_without_media' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.post_target_media m
    join public.post_targets t on t.id = m.post_target_id
    join public.media_assets a on a.id = m.media_asset_id
    where t.post_id = p_post_id and a.purged_at is not null
  ) then
    raise exception 'media_purged' using errcode = '22023', hint = 'Ese archivo se archivó tras publicarse. Vuelve a subirlo.';
  end if;
  if exists (
    select 1 from public.post_target_media m
    join public.post_targets t on t.id = m.post_target_id
    join public.media_assets a on a.id = m.media_asset_id
    where t.post_id = p_post_id and (a.probed_at is null or a.probe_error is not null or a.publish_path is null)
  ) then
    raise exception 'media_not_ready' using errcode = '22023', hint = 'Espera a que terminen de procesarse los archivos.';
  end if;
end $$;
