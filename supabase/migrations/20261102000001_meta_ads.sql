-- Resultados reales de Meta: cuentas publicitarias por marca y métricas de cada anuncio planeado.
create type public.ad_account_status as enum ('active', 'needs_reconnect');

create table public.ad_accounts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  external_id text not null check (external_id ~ '^act_[0-9]+$'),
  name text not null check (char_length(name) between 1 and 200),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  access_token_secret_id uuid not null,
  token_expires_at timestamptz,
  status public.ad_account_status not null default 'active',
  last_error text,
  last_synced_at timestamptz,
  -- Meta pidió esperar: el worker no toca esta cuenta hasta entonces.
  rate_limited_until timestamptz,
  created_at timestamptz not null default now(),
  unique (brand_id, external_id),
  unique (id, brand_id)
);

alter table public.ad_plans
  add column ad_account_id uuid,
  add column meta_campaign_name text check (char_length(meta_campaign_name) <= 200),
  add column insights_synced_at timestamptz,
  add column insights_requested_at timestamptz,
  add column insights_error text;
alter table public.ad_plans add constraint ad_plans_meta_campaign_id_format check (meta_campaign_id is null or meta_campaign_id ~ '^[0-9]+$');
alter table public.ad_plans add constraint ad_plans_ad_account_fk
  foreign key (ad_account_id, brand_id) references public.ad_accounts (id, brand_id) on delete set null (ad_account_id);

-- Vencimiento del token de usuario, para guardarlo con las cuentas publicitarias.
alter table public.oauth_sessions add column user_token_expires_at timestamptz;

-- Sin default: lo que Meta no entrega queda en null, nunca en 0.
create table public.ad_insights_daily (
  ad_plan_id uuid not null references public.ad_plans (id) on delete cascade,
  day date not null,
  spend numeric(14, 2),
  impressions bigint,
  reach bigint,
  clicks bigint,
  link_clicks bigint,
  leads bigint,
  purchases bigint,
  engagements bigint,
  primary key (ad_plan_id, day)
);

-- Totales del rango (el alcance no se puede sumar por día).
create table public.ad_insights_totals (
  ad_plan_id uuid primary key references public.ad_plans (id) on delete cascade,
  date_start date not null,
  date_stop date not null,
  spend numeric(14, 2),
  impressions bigint,
  reach bigint,
  clicks bigint,
  link_clicks bigint,
  leads bigint,
  purchases bigint,
  engagements bigint
);

-- Ligar el anuncio a otra campaña o cuenta invalida los números anteriores.
create function public.reset_ad_insights() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.meta_campaign_id is distinct from old.meta_campaign_id or new.ad_account_id is distinct from old.ad_account_id then
    delete from public.ad_insights_daily where ad_plan_id = new.id;
    delete from public.ad_insights_totals where ad_plan_id = new.id;
    new.insights_synced_at := null;
    new.insights_error := null;
  end if;
  return new;
end $$;
create trigger ad_plans_reset_insights before update of meta_campaign_id, ad_account_id on public.ad_plans
  for each row execute function public.reset_ad_insights();
revoke all on function public.reset_ad_insights() from public, anon, authenticated;

-- El secreto de una cuenta se borra al reemplazarlo o al quitar la cuenta (incluido el borrado en cascada de la marca).
create function public.delete_ad_account_secret() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from vault.secrets where id = old.access_token_secret_id;
    return old;
  end if;
  if new.access_token_secret_id is distinct from old.access_token_secret_id then
    delete from vault.secrets where id = old.access_token_secret_id;
  end if;
  return new;
end $$;
create trigger ad_accounts_secret_cleanup after update of access_token_secret_id or delete on public.ad_accounts
  for each row execute function public.delete_ad_account_secret();
revoke all on function public.delete_ad_account_secret() from public, anon, authenticated;

create index ad_accounts_brand_idx on public.ad_accounts (brand_id);
create index ad_plans_ad_account_idx on public.ad_plans (ad_account_id);

grant all on public.ad_accounts, public.ad_insights_daily, public.ad_insights_totals to service_role;
grant select (id, brand_id, external_id, name, currency, token_expires_at, status, last_error, last_synced_at, created_at) on public.ad_accounts to authenticated;
grant select on public.ad_insights_daily, public.ad_insights_totals to authenticated;
grant insert (ad_account_id, meta_campaign_id, meta_campaign_name),
  update (ad_account_id, meta_campaign_id, meta_campaign_name, insights_requested_at)
  on public.ad_plans to authenticated;

alter table public.ad_accounts enable row level security;
alter table public.ad_insights_daily enable row level security;
alter table public.ad_insights_totals enable row level security;
create policy ad_accounts_team_read on public.ad_accounts for select to authenticated using (public.is_team_member());
create policy ad_insights_daily_team_read on public.ad_insights_daily for select to authenticated using (public.is_team_member());
create policy ad_insights_totals_team_read on public.ad_insights_totals for select to authenticated using (public.is_team_member());
