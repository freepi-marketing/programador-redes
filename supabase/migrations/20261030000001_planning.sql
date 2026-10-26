-- Planeación: campañas, actividades, anuncios planeados y pendientes; nombres del equipo.
create type public.activity_kind as enum ('junta', 'grabacion', 'tarea');
create type public.recurrence as enum ('none', 'daily', 'weekly', 'biweekly', 'monthly');
create type public.campaign_status as enum ('planned', 'active', 'finished');
create type public.ad_objective as enum ('awareness', 'traffic', 'engagement', 'leads', 'sales');
create type public.ad_budget_type as enum ('daily', 'total');
create type public.ad_status as enum ('planned', 'in_review', 'active', 'paused', 'finished');

create table public.team_profiles (
  email text primary key references public.allowed_emails (email) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60)
);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  objective text not null default '' check (char_length(objective) <= 500),
  starts_on date not null,
  ends_on date not null,
  budget_mxn numeric(12, 2) check (budget_mxn >= 0),
  status public.campaign_status not null default 'planned',
  color text check (color ~ '^#[0-9A-Fa-f]{6}$'),
  notes text not null default '' check (char_length(notes) <= 20000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  unique (id, brand_id)
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid references public.brands (id) on delete cascade,
  campaign_id uuid,
  kind public.activity_kind not null,
  title text not null check (char_length(title) between 1 and 120),
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  recurrence public.recurrence not null default 'none',
  recurrence_until date,
  location text not null default '' check (char_length(location) <= 500),
  color text check (color ~ '^#[0-9A-Fa-f]{6}$'),
  assignees text[] not null default '{}' check (cardinality(assignees) <= 20),
  notes text not null default '' check (char_length(notes) <= 20000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at),
  -- Una campaña siempre es de una marca: sin marca no hay campaña.
  check (campaign_id is null or brand_id is not null),
  foreign key (campaign_id, brand_id) references public.campaigns (id, brand_id) on delete set null (campaign_id)
);

create table public.ad_plans (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  campaign_id uuid,
  name text not null check (char_length(name) between 1 and 120),
  objective public.ad_objective not null,
  budget_type public.ad_budget_type not null default 'daily',
  budget_mxn numeric(12, 2) not null check (budget_mxn >= 0),
  starts_on date not null,
  ends_on date,
  status public.ad_status not null default 'planned',
  ads_manager_url text not null default '' check (ads_manager_url = '' or ads_manager_url ~ '^https://'),
  -- La llena el Plan B al ligar el anuncio con su campaña real en Meta.
  meta_campaign_id text,
  notes text not null default '' check (char_length(notes) <= 20000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (campaign_id, brand_id) references public.campaigns (id, brand_id) on delete set null (campaign_id)
);

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid references public.activities (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete cascade,
  ad_plan_id uuid references public.ad_plans (id) on delete cascade,
  text text not null check (char_length(text) between 1 and 300),
  done boolean not null default false,
  assignee text references public.allowed_emails (email) on delete set null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  check (num_nonnulls(activity_id, campaign_id, ad_plan_id) = 1)
);

create index activities_starts_at_idx on public.activities (starts_at);
create index activities_brand_idx on public.activities (brand_id);
create index campaigns_brand_dates_idx on public.campaigns (brand_id, starts_on, ends_on);
create index ad_plans_brand_starts_idx on public.ad_plans (brand_id, starts_on);
create index checklist_activity_idx on public.checklist_items (activity_id);
create index checklist_campaign_idx on public.checklist_items (campaign_id);
create index checklist_ad_plan_idx on public.checklist_items (ad_plan_id);

alter table public.posts add column campaign_id uuid;
alter table public.posts add constraint posts_campaign_fk
  foreign key (campaign_id, brand_id) references public.campaigns (id, brand_id) on delete set null (campaign_id);
create index posts_campaign_idx on public.posts (campaign_id);

create trigger campaigns_updated_at before update on public.campaigns for each row execute function public.set_updated_at();
create trigger activities_updated_at before update on public.activities for each row execute function public.set_updated_at();
create trigger ad_plans_updated_at before update on public.ad_plans for each row execute function public.set_updated_at();

-- Permisos: las tablas nuevas no heredan nada (default privileges revocados en 20261024000002).
grant all on public.team_profiles, public.campaigns, public.activities, public.ad_plans, public.checklist_items to service_role;
grant select, insert, update, delete on public.campaigns, public.activities, public.ad_plans, public.checklist_items to authenticated;
grant select on public.team_profiles to authenticated;

alter table public.team_profiles enable row level security;
alter table public.campaigns enable row level security;
alter table public.activities enable row level security;
alter table public.ad_plans enable row level security;
alter table public.checklist_items enable row level security;

create policy team_profiles_team_read on public.team_profiles for select to authenticated using (public.is_team_member());
create policy campaigns_team on public.campaigns for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());
create policy activities_team on public.activities for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());
create policy ad_plans_team on public.ad_plans for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());
create policy checklist_items_team on public.checklist_items for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());

-- Ligar una publicación a una campaña aunque ya haya salido (no toca su contenido ni su estado).
-- La llave compuesta garantiza que la campaña sea de la misma marca.
create function public.set_post_campaign(p_post_id uuid, p_campaign_id uuid default null) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  update public.posts set campaign_id = p_campaign_id where id = p_post_id;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
end $$;
revoke all on function public.set_post_campaign(uuid, uuid) from public, anon;
grant execute on function public.set_post_campaign(uuid, uuid) to authenticated, service_role;

-- Equipo
create function public.list_team() returns table (email text, display_name text, joined boolean)
language sql stable security definer set search_path = ''
as $$
  select
    a.email,
    coalesce(p.display_name, split_part(a.email, '@', 1)),
    exists (select 1 from auth.users u where lower(u.email) = a.email and u.email_confirmed_at is not null)
  from public.allowed_emails a
  left join public.team_profiles p on p.email = a.email
  where public.is_team_member()
  order by 2
$$;

create function public.add_team_member(p_email text, p_name text default '') returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
begin
  perform public.require_team_member();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  insert into public.allowed_emails (email) values (v_email) on conflict do nothing;
  insert into public.team_profiles (email, display_name)
    values (v_email, coalesce(nullif(trim(p_name), ''), split_part(v_email, '@', 1)))
    on conflict (email) do update set display_name = excluded.display_name;
end $$;

create function public.remove_team_member(p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  if lower(trim(p_email)) = (select lower(email) from auth.users where id = auth.uid()) then
    raise exception 'cannot_remove_self' using errcode = '42501';
  end if;
  delete from public.allowed_emails where email = lower(trim(p_email));
end $$;

revoke all on function public.list_team(), public.add_team_member(text, text), public.remove_team_member(text) from public, anon;
grant execute on function public.list_team(), public.add_team_member(text, text), public.remove_team_member(text) to authenticated, service_role;
