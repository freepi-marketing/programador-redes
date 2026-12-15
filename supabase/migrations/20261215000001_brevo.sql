-- supabase/migrations/20261215000001_brevo.sql
-- Integración de Brevo por marca: cuentas (API Key cifrada en Vault), campañas de email con métricas reales (sin Apple MPP)
-- y nuevos tipos de aviso en Telegram (campaña enviada, alerta de rebotes/spam y resumen diario 9:00 am CDMX).

create table public.brevo_accounts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null unique references public.brands (id) on delete cascade,
  account_name text not null,
  account_email text,
  plan_type text,
  api_key_secret_id uuid not null,
  status text not null default 'active' check (status in ('active', 'needs_reconnect')),
  total_contacts integer,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.brevo_campaigns (
  id uuid primary key default gen_random_uuid(),
  brevo_account_id uuid not null references public.brevo_accounts (id) on delete cascade,
  brand_id uuid not null references public.brands (id) on delete cascade,
  external_id bigint not null,
  name text not null,
  subject text not null default '',
  status text not null,
  scheduled_at timestamptz,
  sent_at timestamptz,
  sent_count integer not null default 0,
  delivered_count integer not null default 0,
  unique_views integer not null default 0,
  -- Aperturas reales excluyendo Apple Mail Privacy Protection (MPP).
  trackable_views integer not null default 0,
  trackable_views_rate numeric(6,2),
  unique_clicks integer not null default 0,
  clickers integer not null default 0,
  hard_bounces integer not null default 0,
  soft_bounces integer not null default 0,
  unsubscriptions integer not null default 0,
  complaints integer not null default 0,
  synced_at timestamptz not null default now(),
  unique (brevo_account_id, external_id)
);

create index brevo_campaigns_brand_sent_idx on public.brevo_campaigns (brand_id, sent_at desc);
create index brevo_campaigns_status_idx on public.brevo_campaigns (status, scheduled_at asc);

alter table public.brevo_accounts enable row level security;
alter table public.brevo_campaigns enable row level security;

create policy brevo_accounts_team_read on public.brevo_accounts for select to authenticated
  using (public.team_role() in ('admin', 'community'));
create policy brevo_campaigns_team_read on public.brevo_campaigns for select to authenticated
  using (public.team_role() in ('admin', 'community'));

grant all on public.brevo_accounts, public.brevo_campaigns to service_role;
grant select on public.brevo_accounts, public.brevo_campaigns to authenticated;

-- Permite registrar avisos de Brevo en notifications_sent sin violar el CHECK constraint.
alter table public.notifications_sent drop constraint if exists notifications_sent_kind_check;
alter table public.notifications_sent
  add constraint notifications_sent_kind_check
  check (kind = any (array[
    'activated',
    'stats_baseline',
    'target_published',
    'target_failed',
    'target_review',
    'milestone',
    'comment',
    'needs_reconnect',
    'ad_baseline',
    'ad_summary',
    'ad_cap',
    'ad_plan_budget',
    'ad_account_problem',
    'ad_campaign_stopped',
    'ad_account_disconnected',
    'team_share',
    'pauta_budget',
    'token_expiring',
    'weekly_report',
    'resurgence',
    'pending_approval',
    'brevo_sent',
    'brevo_alert',
    'brevo_daily'
  ]));
