alter table public.social_accounts
  add column stats_synced_at timestamptz,
  add column stats_error text;

-- Último valor conocido de cada publicación de la cuenta, salga o no de Planner. null = la red no lo dio.
create table public.post_stats (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null,
  brand_id uuid not null references public.brands (id) on delete cascade,
  external_post_id text not null,
  published_at timestamptz not null,
  caption text not null default '',
  permalink text,
  thumbnail_url text,
  media_type text,
  views bigint, reach bigint, likes bigint, comments bigint, shares bigint, saves bigint, clicks bigint,
  avg_watch_ms bigint,
  completion_rate numeric(5, 4),
  -- Curva de retención: [{ "sec": 0, "share": 1 }, ...]; null si la red no la da.
  retention jsonb,
  synced_at timestamptz not null default now(),
  unique (social_account_id, external_post_id),
  foreign key (social_account_id, brand_id) references public.social_accounts (id, brand_id) on delete cascade
);
create index post_stats_brand_published on public.post_stats (brand_id, published_at desc);

-- Una fila por día: la curva de seguidores se arma con estas fotos.
create table public.account_stats_daily (
  social_account_id uuid not null,
  brand_id uuid not null references public.brands (id) on delete cascade,
  day date not null,
  followers bigint, views bigint, reach bigint, interactions bigint,
  primary key (social_account_id, day),
  foreign key (social_account_id, brand_id) references public.social_accounts (id, brand_id) on delete cascade
);

alter table public.post_stats enable row level security;
alter table public.account_stats_daily enable row level security;
create policy post_stats_team_read on public.post_stats for select to authenticated using (public.is_team_member());
create policy account_stats_team_read on public.account_stats_daily for select to authenticated using (public.is_team_member());
-- Los privilegios por defecto no conceden nada: solo lectura para el equipo, escritura solo del worker.
grant all on public.post_stats, public.account_stats_daily to service_role;
grant select on public.post_stats, public.account_stats_daily to authenticated;
