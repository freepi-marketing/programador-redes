-- Los medios viven en Cloudflare R2; Supabase Storage ya no se usa.
-- probe_attempts y next_probe_at también los crea 20261025000004_worker_rpcs.sql (se ejecutó antes); de ahí el "if not exists".
alter table public.media_assets
  add column if not exists upload_id text,
  add column if not exists probe_attempts integer not null default 0,
  add column if not exists next_probe_at timestamptz not null default now();

drop index if exists public.media_assets_pending_probe_idx;
create index media_assets_pending_probe_idx on public.media_assets (next_probe_at)
  where uploaded_at is not null and probed_at is null and probe_error is null;

-- Solo el servidor (service_role) crea y actualiza medios; el equipo puede verlos y borrarlos.
revoke insert, update on public.media_assets from authenticated;

-- Sin acceso al bucket viejo de Supabase Storage.
drop policy if exists media_objects_team_select on storage.objects;
drop policy if exists media_objects_team_insert on storage.objects;
drop policy if exists media_objects_team_delete on storage.objects;
