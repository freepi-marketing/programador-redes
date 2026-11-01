-- Monitor de gasto. Las llaves son el external_id: la misma cuenta puede estar en varias marcas.
create table public.ad_account_state (
  ad_account_external_id text primary key,
  -- null = todavía ninguna lectura exitosa.
  currency text,
  timezone_name text,
  account_status integer,
  amount_spent numeric(16, 2),
  spend_cap numeric(16, 2),
  balance numeric(16, 2),
  synced_at timestamptz,
  -- También los intentos fallidos: un error no se reintenta cada 5 minutos.
  attempted_at timestamptz,
  error text
);

create table public.ad_campaign_state (
  ad_account_external_id text not null,
  campaign_id text not null,
  name text not null default '',
  effective_status text not null,
  daily_budget numeric(16, 2),
  lifetime_budget numeric(16, 2),
  stop_time timestamptz,
  running boolean not null,
  stopped_at timestamptz,
  synced_at timestamptz not null default now(),
  primary key (ad_account_external_id, campaign_id)
);

-- Meta revisa el gasto unos 2 días: cada lectura sobrescribe.
create table public.ad_spend_daily (
  ad_account_external_id text not null,
  campaign_id text not null,
  day date not null,
  spend numeric(14, 2) not null,
  currency text not null,
  campaign_name text not null default '',
  primary key (ad_account_external_id, campaign_id, day)
);
create index ad_spend_daily_day on public.ad_spend_daily (day);

create table public.ad_campaign_caps (
  ad_account_external_id text not null,
  campaign_id text not null,
  monthly_cap numeric(14, 2) not null check (monthly_cap > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (ad_account_external_id, campaign_id)
);

alter table public.ad_account_state enable row level security;
alter table public.ad_campaign_state enable row level security;
alter table public.ad_spend_daily enable row level security;
alter table public.ad_campaign_caps enable row level security;
create policy ad_account_state_team_read on public.ad_account_state for select to authenticated using (public.is_team_member());
create policy ad_campaign_state_team_read on public.ad_campaign_state for select to authenticated using (public.is_team_member());
create policy ad_spend_daily_team_read on public.ad_spend_daily for select to authenticated using (public.is_team_member());
create policy ad_campaign_caps_team_read on public.ad_campaign_caps for select to authenticated using (public.is_team_member());
grant all on public.ad_account_state, public.ad_campaign_state, public.ad_spend_daily, public.ad_campaign_caps to service_role;
grant select on public.ad_account_state, public.ad_campaign_state, public.ad_spend_daily, public.ad_campaign_caps to authenticated;

-- Lo único que el equipo cambia aquí. p_cap null quita el tope.
create function public.set_ad_campaign_cap(p_account text, p_campaign text, p_cap numeric) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_team_member() then
    raise exception 'not_team_member' using errcode = '42501';
  end if;
  if p_cap is null then
    delete from public.ad_campaign_caps where ad_account_external_id = p_account and campaign_id = p_campaign;
    return;
  end if;
  if p_cap <= 0 then
    raise exception 'invalid_cap' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ad_campaign_state where ad_account_external_id = p_account and campaign_id = p_campaign) then
    raise exception 'unknown_campaign' using errcode = '22023';
  end if;
  insert into public.ad_campaign_caps (ad_account_external_id, campaign_id, monthly_cap, updated_by, updated_at)
  values (p_account, p_campaign, round(p_cap, 2), auth.uid(), now())
  on conflict (ad_account_external_id, campaign_id)
  do update set monthly_cap = excluded.monthly_cap, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end $$;
revoke all on function public.set_ad_campaign_cap(text, text, numeric) from public, anon;
grant execute on function public.set_ad_campaign_cap(text, text, numeric) to authenticated;

alter table public.notifications_sent drop constraint notifications_sent_kind_check;
alter table public.notifications_sent add constraint notifications_sent_kind_check check (kind in (
  'activated', 'stats_baseline', 'target_published', 'target_failed', 'target_review', 'milestone', 'comment', 'needs_reconnect',
  'ad_baseline', 'ad_summary', 'ad_cap', 'ad_plan_budget', 'ad_account_problem', 'ad_campaign_stopped'
));
