-- Pautas: lo que se le cobra a cada cliente por una campaña, lo que gastó y el saldo que se arrastra.
create table public.pautas (
  id uuid primary key default gen_random_uuid(),
  -- Solo las importadas de clientes que no son marca van sin marca (legacy_client) y no se editan.
  brand_id uuid references public.brands (id) on delete restrict,
  legacy_client text,
  name text not null check (length(trim(name)) > 0),
  platform text not null check (platform in ('meta', 'google')),
  internal boolean not null default false,
  price numeric(14, 2) not null check (price >= 0),
  commission_pct numeric(6, 2) check (commission_pct between -100 and 100),
  budget numeric(14, 2),
  starts_on date,
  ends_on date,
  manual_cost numeric(14, 2) check (manual_cost >= 0),
  cancelled boolean not null default false,
  paid boolean not null default false,
  paid_on date,
  imported boolean not null default false,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  budget_changed_at timestamptz,
  check ((brand_id is null) <> (legacy_client is null)),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  check (not internal or commission_pct is null)
);
create index pautas_brand_start_idx on public.pautas (brand_id, starts_on);
create trigger pautas_updated_at before update on public.pautas for each row execute function public.set_updated_at();

-- Los avisos del 80 y 100% se rearman si el presupuesto cambió después del aviso.
create function public.pautas_budget_changed() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.budget is distinct from old.budget then new.budget_changed_at := now(); end if;
  return new;
end $$;
create trigger pautas_budget_changed before update on public.pautas for each row execute function public.pautas_budget_changed();

create table public.pauta_campaigns (
  pauta_id uuid not null references public.pautas (id) on delete cascade,
  ad_account_external_id text not null,
  campaign_id text not null,
  primary key (pauta_id, ad_account_external_id, campaign_id)
);

alter table public.pautas enable row level security;
alter table public.pauta_campaigns enable row level security;
create policy pautas_team_read on public.pautas for select to authenticated using (public.is_team_member());
create policy pautas_team_write on public.pautas for all to authenticated
  using (public.is_team_member() and brand_id is not null) with check (public.is_team_member() and brand_id is not null);
create policy pauta_campaigns_team on public.pauta_campaigns for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());
grant all on public.pautas, public.pauta_campaigns to service_role;
grant select, delete on public.pautas to authenticated;
grant insert (brand_id, name, platform, internal, price, commission_pct, budget, starts_on, ends_on, manual_cost, cancelled, paid, paid_on),
  update (brand_id, name, platform, internal, price, commission_pct, budget, starts_on, ends_on, manual_cost, cancelled, paid, paid_on)
  on public.pautas to authenticated;
grant select, insert, delete on public.pauta_campaigns to authenticated;

-- Costo real: el manual manda; si no, el gasto de Meta de sus campañas entre inicio y fin (hoy si no hay fin).
create view public.pauta_costs with (security_invoker = true) as
select
  p.id as pauta_id,
  coalesce(p.manual_cost, meta.spend) as cost,
  meta.spend as meta_spend,
  meta.currency,
  coalesce(meta.campaigns, 0) as campaigns,
  meta.running
from public.pautas p
left join lateral (
  select
    (select sum(s.spend) from public.ad_spend_daily s
      join public.pauta_campaigns c on c.ad_account_external_id = s.ad_account_external_id and c.campaign_id = s.campaign_id
      where c.pauta_id = p.id and s.day >= p.starts_on and s.day <= coalesce(p.ends_on, current_date)) as spend,
    (select min(s.currency) from public.ad_spend_daily s
      join public.pauta_campaigns c on c.ad_account_external_id = s.ad_account_external_id and c.campaign_id = s.campaign_id
      where c.pauta_id = p.id) as currency,
    (select count(*) from public.pauta_campaigns c where c.pauta_id = p.id) as campaigns,
    (select bool_or(st.running) from public.ad_campaign_state st
      join public.pauta_campaigns c on c.ad_account_external_id = st.ad_account_external_id and c.campaign_id = st.campaign_id
      where c.pauta_id = p.id) as running
) meta on true;
grant select on public.pauta_costs to authenticated, service_role;

-- Guarda una pauta con sus campañas de una vez. Devuelve el id.
create function public.save_pauta(p_id uuid, p_data jsonb, p_campaigns jsonb) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_internal boolean := coalesce((p_data ->> 'internal')::boolean, false);
begin
  if not public.is_team_member() then
    raise exception 'not_team_member' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.pautas (brand_id, name, platform, internal, price, commission_pct, budget, starts_on, ends_on, manual_cost, cancelled, paid, paid_on)
    values (
      (p_data ->> 'brand_id')::uuid, p_data ->> 'name', p_data ->> 'platform', v_internal, (p_data ->> 'price')::numeric,
      case when v_internal then null else (p_data ->> 'commission_pct')::numeric end, (p_data ->> 'budget')::numeric,
      (p_data ->> 'starts_on')::date, (p_data ->> 'ends_on')::date, (p_data ->> 'manual_cost')::numeric,
      coalesce((p_data ->> 'cancelled')::boolean, false), coalesce((p_data ->> 'paid')::boolean, false), (p_data ->> 'paid_on')::date
    ) returning id into v_id;
  else
    update public.pautas set
      brand_id = (p_data ->> 'brand_id')::uuid, name = p_data ->> 'name', platform = p_data ->> 'platform', internal = v_internal,
      price = (p_data ->> 'price')::numeric, commission_pct = case when v_internal then null else (p_data ->> 'commission_pct')::numeric end,
      budget = (p_data ->> 'budget')::numeric, starts_on = (p_data ->> 'starts_on')::date, ends_on = (p_data ->> 'ends_on')::date,
      manual_cost = (p_data ->> 'manual_cost')::numeric, cancelled = coalesce((p_data ->> 'cancelled')::boolean, false),
      paid = coalesce((p_data ->> 'paid')::boolean, false), paid_on = (p_data ->> 'paid_on')::date
    where id = v_id;
    if not found then
      raise exception 'pauta_not_found' using errcode = '22023';
    end if;
  end if;
  delete from public.pauta_campaigns where pauta_id = v_id;
  insert into public.pauta_campaigns (pauta_id, ad_account_external_id, campaign_id)
  select v_id, c ->> 'account', c ->> 'campaign' from jsonb_array_elements(coalesce(p_campaigns, '[]'::jsonb)) c
  on conflict do nothing;
  return v_id;
end $$;
revoke all on function public.save_pauta(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_pauta(uuid, jsonb, jsonb) to authenticated;

alter table public.notifications_sent drop constraint notifications_sent_kind_check;
alter table public.notifications_sent add constraint notifications_sent_kind_check check (kind in (
  'activated', 'stats_baseline', 'target_published', 'target_failed', 'target_review', 'milestone', 'comment', 'needs_reconnect',
  'ad_baseline', 'ad_summary', 'ad_cap', 'ad_plan_budget', 'ad_account_problem', 'ad_campaign_stopped', 'ad_account_disconnected',
  'team_share', 'pauta_budget'
));

-- Historial de la hoja "Seguimiento de Pautas" con sus números tal cual: el costo va como costo manual.
insert into public.pautas (brand_id, legacy_client, name, platform, internal, price, commission_pct, budget, starts_on, ends_on, manual_cost, cancelled, paid, imported, created_by, created_at)
select b.id, v.legacy_client, v.name, v.platform, v.internal, v.price, v.pct, v.budget, v.starts_on::date, v.ends_on::date, v.cost, v.cancelled, v.paid, true, null,
  -- El orden de la hoja se conserva en created_at para desempatar.
  timestamptz '2026-11-04 00:00:00+00' + make_interval(secs => v.ord)
from (values
  (1, 'SEAL Internacional', null, 'SEAL - CAMP - 2025 - EQ1', 'meta', false, 1850.0, 0.0, 1850.0, '2025-01-14', '2025-01-19', 1173.0, false, false),
  (2, null, 'Bodegas Turquesa', 'TURQUESA - CAMP - E', 'meta', false, 1500.0, 0.0, 1500.0, '2025-01-14', '2025-01-20', 596.0, false, false),
  (3, 'SEAL Internacional', null, 'SEAL - CAMP - 2025 - EQ2', 'meta', false, 1850.0, 0.0, 1850.0, '2025-01-27', '2025-01-31', 672.0, false, false),
  (4, null, 'Bodegas Turquesa', 'TURQUESA - CAMP -F', 'meta', false, 500.0, 0.0, 500.0, '2025-02-07', '2025-02-09', 264.0, false, true),
  (5, 'SEAL Internacional', null, 'SEAL - CAMP - 2025 - FQ1', 'meta', false, 1850.0, 0.0, 1850.0, '2025-02-12', '2025-02-23', 1850.0, false, false),
  (6, 'SEAL Internacional', null, 'SEAL - CAMP - 2025 -FQ2', 'meta', false, 1850.0, 52.97, 870.0, '2025-02-18', '2025-02-27', 2725.0, false, false),
  (7, 'SEAL Internacional', null, 'SEAL - CAMP - 2025 - MQ1', 'meta', false, 1850.0, 0.0, 1850.0, '2025-03-06', '2025-03-12', 1800.0, false, false),
  (8, null, 'Bodegas Turquesa', 'TURQUESA - CAMP - M', 'meta', false, 1500.0, 0.0, 1500.0, '2025-03-21', '2025-03-29', 1096.0, false, false),
  (9, 'SEAL Internacional', null, 'SEAL - CAMP - 2025 - MQ2', 'meta', false, 1850.0, 33.78, 1225.0, '2025-03-25', '2025-03-30', 1275.0, false, false),
  (10, null, 'Bodegas Turquesa', 'TURQUESA - CAMP - A', 'meta', false, 1500.0, 0.0, -546.0, '2025-04-02', '2025-04-05', 998.0, false, false),
  (11, 'Freeby', null, 'FBY - CAMP - 2025 - A', 'meta', false, 607.14, 0.0, 607.14, '2025-04-03', '2025-04-05', 607.14, false, false),
  (12, 'SEAL Internacional', null, 'SEAL - CAMP - 2025 - AQ1', 'meta', false, 1850.0, 0.0, 1850.0, '2025-04-11', '2025-04-19', 1462.0, false, false),
  (13, 'SEAL Internacional', null, 'SEAL - CAMP - 2025 - AQ2', 'meta', false, 2000.0, 47.67, 1046.54, '2025-04-25', '2025-05-02', 1434.54, false, false),
  (14, 'SEAL Internacional', null, 'SEAL - CAMP - 2025', 'meta', false, 1850.0, 0.0, 1850.0, '2025-05-12', '2025-05-20', 1120.77, false, false),
  (15, null, 'Tecno Climatik', 'TECNO - CAMP - 2025', 'meta', false, 1000.0, 0.0, 1000.0, '2025-05-15', '2025-05-30', 1000.0, false, false),
  (16, 'Freeby', null, 'FREEBY CAMPAÑA TENTATIVA INTERACCIÓN', 'meta', false, 0.0, 0.0, null, null, null, 0.0, true, false),
  (17, 'Freeby', null, 'FREEBY CAMPAÑA TENTATIVA RECONOCIMIENTO', 'meta', false, 0.0, 0.0, null, null, null, 0.0, true, false),
  (18, 'SEAL Internacional', null, 'SEAL - CAMP - 2025', 'meta', false, 1850.0, 66.33, 622.87, '2025-05-26', '2025-06-01', 1352.1, false, false),
  (19, 'SEAL Internacional', null, 'SEAL - CAMP - VISA - 001', 'meta', false, 1850.0, 0.0, 1850.0, '2025-06-11', '2025-06-19', 1540.0, false, true),
  (20, null, 'Tecno Climatik', 'TECNO CLIMATIK - CAMP - PERS - 002', 'meta', false, 1500.0, 2.67, 1460.0, '2025-06-11', '2025-06-18', 1460.0, false, false),
  (21, 'SEAL Internacional', null, 'SEAL - CAMP - VISA TRAF', 'meta', false, 1850.0, 67.98, 592.39, '2025-06-24', '2025-06-30', 591.59, false, true),
  (22, 'SEAL Internacional', null, 'SEAL - CAMP - VISA - JUL 001', 'meta', false, 1850.0, 0.0, 1850.0, '2025-07-17', '2025-07-23', 1910.31, false, true),
  (23, 'SEAL Internacional', null, 'SEAL - CAMP - VISA - JUL 002', 'meta', false, 1850.0, 0.0, 1850.0, '2025-07-17', '2025-07-23', 2100.49, false, true),
  (24, 'SEAL Internacional', null, 'SEAL - CAMP - VISAS - AGO - VENTA', 'meta', false, 1850.0, 0.0, 1850.0, '2025-08-19', '2025-08-31', 2500.0, false, true),
  (25, 'SEAL Internacional', null, 'SEAL - CAMP - RET - VISA -AGO', 'meta', false, 1850.0, 34.32, 1215.0, '2025-08-26', '2025-08-29', 565.0, false, true),
  (26, 'SEAL Internacional', null, 'SEAL - CAMP - SEPT - Q1', 'meta', false, 1850.0, 0.0, 1850.0, '2025-09-22', '2025-10-01', 1856.58, false, false),
  (27, 'SEAL Internacional', null, 'SEAL - CAMP - SEPT - Q2', 'meta', false, 1850.0, 41.17, 1088.44, '2025-09-22', '2025-10-02', 1081.86, false, true),
  (28, 'SEAL Internacional', null, 'SEAL OCT - LEADS - VISA', 'meta', false, 1850.0, 8.0, 1748.07, '2025-10-23', '2025-11-27', 1748.07, false, false),
  (29, 'SEAL Internacional', null, 'SEAL - VISA - OCT', 'meta', false, 1850.0, 12.98, 1609.93, '2025-10-22', '2025-10-30', 1609.93, false, false),
  (30, 'SEAL Internacional', null, 'SEAL - VISAS - NOV', 'meta', false, 2000.0, 45.1, 1098.05, '2025-11-24', '2025-11-30', 1098.05, false, false),
  (31, 'SEAL Internacional', null, 'SEAL VISAS DIC', 'meta', false, 2000.0, 32.96, 1340.85, '2025-12-16', '2025-12-20', 1340.85, false, false),
  (32, 'SEAL Internacional', null, 'SEAL - VISAS - ENERO - 2026', 'meta', false, 2000.0, 39.48, 1210.49, '2026-01-22', '2026-01-27', 1210.49, false, false),
  (33, 'SEAL Internacional', null, 'SEAL UK FEBRERO', 'meta', false, 2000.0, 17.93, 1641.42, '2026-02-17', '2026-02-28', 1641.42, false, false),
  (34, 'SEAL Internacional', null, 'SEAL - MARZO - ESTUDIOS', 'meta', false, 2000.0, 28.04, 1439.17, '2026-03-05', '2026-03-10', 1439.17, false, false),
  (35, 'Freeleads', null, 'FREELEADS - CAMP 001', 'meta', true, 2377.1, null, 2377.1, '2026-03-30', '2026-04-12', 2377.1, false, false),
  (36, 'SEAL Internacional', null, 'SEAL ABRIL ESTUDIOS Y ANIVERSARIO', 'meta', false, 2000.0, -3.11, 2062.23, '2026-04-16', '2026-04-28', 2062.23, false, false),
  (37, 'SEAL Internacional', null, 'SEAL MAYO ESTUDIOS', 'meta', false, 2000.0, 8.77, 1824.54, '2026-05-25', '2026-06-02', 1824.54, false, false),
  (38, 'SEAL Internacional', null, 'SEAL - CAMP - JUN', 'meta', false, 2000.0, 17.79, 1644.12, '2026-06-22', '2026-06-30', 1644.12, false, false),
  (39, 'Freeleads', null, 'FREELEADS - RECON - JUN', 'meta', true, 717.39, null, null, '2026-06-22', '2026-06-30', 0.0, false, false),
  (40, 'SEAL Internacional', null, 'SEAL - CAMP - JUL - VISA', 'meta', false, 2000.0, 15.0, 1700.0, '2026-07-15', '2026-07-20', 953.79, false, false),
  (41, 'SEAL Internacional', null, 'GOOGLE - SEAL - CAMP - VISAS', 'google', false, 1000.0, 0.0, 1000.0, '2026-08-27', '2026-08-31', 1000.0, false, false),
  (42, 'SEAL Internacional', null, 'META - SEAL - AGOSTO - VISAS', 'meta', false, 1000.0, 44.95, 550.55, '2026-08-17', '2026-08-22', 1296.76, false, false),
  (43, 'SEAL Internacional', null, 'SEPT - CAMP - VISAS', 'meta', false, 2000.0, 14.22, 1715.6, '2026-09-18', '2026-09-30', 1715.6, false, false),
  (44, 'Freeleads', null, 'FREELEADS SEPT QUINCENA 2', 'meta', true, 1937.77, null, null, '2026-09-28', '2026-10-06', 1937.77, false, false),
  (45, 'Freeleads', null, 'FREELEADS - AGO - INT', 'meta', true, 1575.13, null, null, '2026-08-01', '2026-08-31', 1575.13, false, false)
) as v(ord, brand, legacy_client, name, platform, internal, price, pct, budget, starts_on, ends_on, cost, cancelled, paid)
left join public.brands b on b.name = v.brand
where v.brand is null or b.id is not null;
