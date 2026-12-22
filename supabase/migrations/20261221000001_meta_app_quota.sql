-- Último porcentaje real de cuota de la Meta App leído del encabezado X-App-Usage / X-Business-Use-Case-Usage.

create table if not exists public.meta_app_quota (
  id integer primary key default 1 check (id = 1),
  call_count smallint not null default 0,
  total_cputime smallint not null default 0,
  total_time smallint not null default 0,
  peak_pct smallint not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.meta_app_quota enable row level security;

drop policy if exists meta_app_quota_select on public.meta_app_quota;
create policy meta_app_quota_select on public.meta_app_quota
  for select to authenticated
  using (public.is_team_member());

grant select on public.meta_app_quota to authenticated;
grant all on public.meta_app_quota to service_role;
