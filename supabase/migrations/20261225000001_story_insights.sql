-- Estadísticas de Historias de Instagram: captura híbrida (worker mientras están vivas < 24 h + webhook story_insights al vencer).

create table if not exists public.ig_story_insights (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references public.social_accounts (id) on delete cascade,
  brand_id uuid not null references public.brands (id) on delete cascade,
  external_story_id text not null,
  media_type text,
  thumbnail_url text,
  published_at timestamptz,
  views bigint,
  reach bigint,
  replies bigint,
  taps_forward bigint,
  taps_back bigint,
  exits bigint,
  source text not null default 'poll' check (source in ('poll', 'webhook')),
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (social_account_id, external_story_id)
);

create index if not exists ig_story_insights_brand_published_idx
  on public.ig_story_insights (brand_id, published_at desc nulls last);

create index if not exists ig_story_insights_account_published_idx
  on public.ig_story_insights (social_account_id, published_at desc nulls last);

alter table public.ig_story_insights enable row level security;

drop policy if exists ig_story_insights_select on public.ig_story_insights;
create policy ig_story_insights_select on public.ig_story_insights
  for select to authenticated
  using ((select public.is_team_member()));

grant select on public.ig_story_insights to authenticated;
grant all on public.ig_story_insights to service_role;
