-- Tipos
create type public.network as enum ('instagram', 'facebook', 'tiktok', 'youtube');
create type public.account_status as enum ('active', 'needs_reconnect', 'disabled');
create type public.media_kind as enum ('image', 'video');
create type public.post_source as enum ('panel', 'claude');
create type public.target_format as enum ('post', 'carousel', 'reel', 'story', 'video', 'short', 'photo_carousel');
create type public.target_status as enum ('draft', 'pending_approval', 'scheduled', 'publishing', 'published', 'failed', 'expired', 'paused');
create type public.notify_on as enum ('failures', 'failures_and_success');

create function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- Equipo
create table public.allowed_emails (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);

-- Marcas
create table public.brands (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  logo_path text,
  color text not null default '#6366F1' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  timezone text not null default 'America/Mexico_City',
  auto_approve_claude boolean not null default false,
  created_at timestamptz not null default now()
);

-- Cuentas conectadas
create table public.social_accounts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  network public.network not null,
  external_id text not null,
  display_name text not null,
  avatar_url text,
  access_token_secret_id uuid,
  refresh_token_secret_id uuid,
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  status public.account_status not null default 'active',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, network, external_id)
);
create trigger social_accounts_updated_at before update on public.social_accounts
  for each row execute function public.set_updated_at();

-- Sesiones OAuth temporales (token de usuario mientras se eligen cuentas)
create table public.oauth_sessions (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  network public.network not null,
  user_token_secret_id uuid not null,
  created_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '15 minutes',
  created_at timestamptz not null default now()
);

-- Biblioteca de medios
create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  storage_path text not null unique,
  kind public.media_kind not null,
  mime text not null,
  width integer,
  height integer,
  duration_sec numeric(10, 3),
  size_bytes bigint not null,
  thumbnail_path text,
  uploaded_at timestamptz,
  probed_at timestamptz,
  probe_error text,
  created_at timestamptz not null default now()
);
create index media_assets_brand_created_idx on public.media_assets (brand_id, created_at desc);
create index media_assets_pending_probe_idx on public.media_assets (created_at)
  where uploaded_at is not null and probed_at is null and probe_error is null;

-- Publicaciones
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  base_caption text not null default '',
  scheduled_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  source public.post_source not null default 'panel',
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger posts_updated_at before update on public.posts
  for each row execute function public.set_updated_at();

create table public.post_targets (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  social_account_id uuid not null references public.social_accounts (id) on delete cascade,
  format public.target_format not null,
  caption_override text,
  options jsonb not null default '{}'::jsonb,
  status public.target_status not null default 'draft',
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  checkpoint jsonb,
  external_id text,
  permalink text,
  last_error text,
  published_at timestamptz
);
create index post_targets_due_idx on public.post_targets (status, next_attempt_at);

create table public.post_target_media (
  post_target_id uuid not null references public.post_targets (id) on delete cascade,
  media_asset_id uuid not null references public.media_assets (id) on delete restrict,
  position smallint not null,
  primary key (post_target_id, position)
);

create table public.publish_events (
  id bigint generated always as identity primary key,
  post_target_id uuid not null references public.post_targets (id) on delete cascade,
  attempt integer not null,
  request_summary jsonb,
  response jsonb,
  result_kind text not null,
  created_at timestamptz not null default now()
);

-- Ajustes por usuario
create table public.notification_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  telegram_chat_id bigint,
  notify_on public.notify_on not null default 'failures',
  linked_at timestamptz
);

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  key_hash text not null unique,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
