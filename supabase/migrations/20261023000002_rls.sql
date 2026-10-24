create function public.is_team_member() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.allowed_emails
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.is_team_member() from public, anon;
grant execute on function public.is_team_member() to authenticated, service_role;

-- Grants explícitos (RLS decide qué filas)
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
revoke all on table public.allowed_emails, public.oauth_sessions, public.api_keys from authenticated;

alter table public.allowed_emails enable row level security;
alter table public.brands enable row level security;
alter table public.social_accounts enable row level security;
alter table public.oauth_sessions enable row level security;
alter table public.media_assets enable row level security;
alter table public.posts enable row level security;
alter table public.post_targets enable row level security;
alter table public.post_target_media enable row level security;
alter table public.publish_events enable row level security;
alter table public.notification_settings enable row level security;
alter table public.api_keys enable row level security;

create policy brands_team on public.brands for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());

-- Las cuentas solo se escriben desde el servidor (service_role)
create policy social_accounts_team_read on public.social_accounts for select to authenticated
  using (public.is_team_member());

create policy media_assets_team on public.media_assets for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());
create policy posts_team on public.posts for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());
create policy post_targets_team on public.post_targets for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());
create policy post_target_media_team on public.post_target_media for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());
create policy publish_events_team_read on public.publish_events for select to authenticated
  using (public.is_team_member());
create policy notification_settings_own on public.notification_settings for all to authenticated
  using (user_id = auth.uid() and public.is_team_member())
  with check (user_id = auth.uid() and public.is_team_member());

-- Bucket privado de medios
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 1073741824, array['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'])
on conflict (id) do nothing;

create policy media_objects_team_select on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_team_member());
create policy media_objects_team_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_team_member());
create policy media_objects_team_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_team_member());
