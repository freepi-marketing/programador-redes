# Planeación (Plan A) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Actividades (juntas, grabaciones, tareas), campañas y anuncios planeados de Meta, con notas, pendientes y responsables del equipo, en el mismo calendario de publicaciones.

**Architecture:**
- **Base de datos:** cuatro tablas nuevas con RLS de equipo, llaves foráneas compuestas para no mezclar marcas, y RPC security definer para el equipo y para ligar publicaciones a campañas.
- **Lógica pura** en `src/lib/planning/` (capas, validación con zod, horas y repeticiones), con pruebas.
- **Datos:** consultas en `src/lib/planning/queries.ts` y server actions en `src/app/(app)/planning/actions.ts`.
- **Interfaz:** ventanas sobre el calendario con el mismo patrón de URL que el editor (`?actividad=`, `?campana=`, `?anuncio=`, `?crear=`).

**Tech Stack:** Supabase local (Postgres 17, RLS), Next.js 15.5 App Router, React 19, Tailwind 4 con tokens, zod 4, date-fns 4 + @date-fns/tz, lucide-react, Vitest.

**Spec:** `programador-redes/docs/specs/2026-10-26-programador-planeacion.md`

---

## Reglas para quien ejecute

- **Dónde trabajar:** repo `/Users/javierlara/Documents/Claude/Projects/programador-redes`. Comandos desde la raíz.
- **Base de datos:**
  - **NUNCA** `supabase db reset`: borra las cuentas reales conectadas.
  - La migración se aplica con `supabase migration up` y luego `pnpm db:types`.
  - `pnpm test:db` es seguro: crea y limpia sus propios datos.
- **Compilación:** **NUNCA** `next build` / `pnpm build`, porque rompe el servidor de desarrollo que está corriendo.
- **Clases:** `cn` solo concatena. Nunca pases en `className` una propiedad que el componente ya fija; usa sus variantes (`Button size`, `Input inline`, `Badge size`, `BrandDot size`, `Modal size`).
- **Botones:** `Button` es `type="button"` por defecto.
- **Commits:** en español, terminando con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/20261030000001_planning.sql` | Tablas, RLS, RPC de equipo y `set_post_campaign` |
| `packages/db/tests/planning.test.ts` | Pruebas de base de datos |
| `apps/web/src/lib/planning/constants.ts` (+test) | Etiquetas, tonos, colores, capas, moneda |
| `apps/web/src/lib/planning/schemas.ts` (+test) | Validación de actividad, campaña, anuncio y pendientes |
| `apps/web/src/lib/planning/times.ts` (+test) | Fecha/hora local → UTC, atajos de duración, repeticiones |
| `apps/web/src/lib/planning/form-values.ts` (+test) | Valores iniciales de las ventanas |
| `apps/web/src/lib/planning/queries.ts` | Lecturas (calendario, elementos, equipo, campañas) |
| `apps/web/src/app/(app)/planning/actions.ts` | Guardar y borrar |
| `apps/web/src/app/(app)/equipo/*` | Página de equipo y sus acciones |
| `apps/web/src/app/(app)/planning/form-parts.tsx` | Pestañas, segmentos, colores, responsables, pendientes, pie |
| `apps/web/src/app/(app)/planning/activity-modal.tsx`, `campaign-modal.tsx`, `ad-modal.tsx` | Ventanas |
| `apps/web/src/app/(app)/calendar/*` | Capas, chips, selector "¿Qué quieres crear?" y conexión de ventanas |
| `apps/web/src/app/(app)/posts/*` | Campo "Campaña" en el editor |

---

### Task 1: Base de datos

**Files:**
- Create: `supabase/migrations/20261030000001_planning.sql`
- Create: `packages/db/tests/planning.test.ts`
- Modify (generado): `packages/db/src/types.ts`

- [ ] **Step 1: Pruebas que fallan**

`packages/db/tests/planning.test.ts`:

```ts
import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { admin, signedInClient } from './helpers'

let member: SupabaseClient<Database>
let outsider: SupabaseClient<Database>
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  outsider = await signedInClient({ allowed: false })
})

async function brand() {
  const { data } = await admin.from('brands').insert({ name: `Plan ${randomUUID().slice(0, 8)}` }).select('id').single()
  return data!.id
}
async function campaign(brandId: string) {
  const { data, error } = await admin
    .from('campaigns')
    .insert({ brand_id: brandId, name: 'Buen Fin', starts_on: '2026-11-13', ends_on: '2026-11-20' })
    .select('id')
    .single()
  if (error) throw error
  return data!.id
}

describe('planeación', () => {
  it('un miembro crea, edita y borra actividad, campaña, anuncio y pendientes', async () => {
    const brandId = await brand()
    const { data: c, error: ce } = await member
      .from('campaigns')
      .insert({ brand_id: brandId, name: 'Lanzamiento', starts_on: '2026-11-01', ends_on: '2026-11-30', budget_mxn: 5000 })
      .select('id')
      .single()
    expect(ce).toBeNull()
    const { data: a, error: ae } = await member
      .from('activities')
      .insert({ brand_id: brandId, campaign_id: c!.id, kind: 'junta', title: 'Arranque', starts_at: '2026-11-02T16:00:00Z', recurrence: 'weekly' })
      .select('id')
      .single()
    expect(ae).toBeNull()
    const { error: ade } = await member
      .from('ad_plans')
      .insert({ brand_id: brandId, campaign_id: c!.id, name: 'Leads', objective: 'leads', budget_mxn: 300, starts_on: '2026-11-05' })
    expect(ade).toBeNull()
    const { error: ie } = await member.from('checklist_items').insert({ activity_id: a!.id, text: 'Definir oferta' })
    expect(ie).toBeNull()
    const { error: ue } = await member.from('activities').update({ title: 'Arranque v2' }).eq('id', a!.id)
    expect(ue).toBeNull()
    const { error: de } = await member.from('activities').delete().eq('id', a!.id)
    expect(de).toBeNull()
    const { data: left } = await admin.from('checklist_items').select('id').eq('activity_id', a!.id)
    expect(left).toEqual([])
  })

  it('alguien fuera del equipo no ve ni crea nada', async () => {
    const brandId = await brand()
    await campaign(brandId)
    const { data } = await outsider.from('campaigns').select('id').eq('brand_id', brandId)
    expect(data).toEqual([])
    const { error } = await outsider.from('activities').insert({ kind: 'tarea', title: 'x', starts_at: '2026-11-02T16:00:00Z' })
    expect(error).not.toBeNull()
  })

  it('un pendiente tiene exactamente un padre', async () => {
    const brandId = await brand()
    const campaignId = await campaign(brandId)
    const { data: a } = await admin.from('activities').insert({ kind: 'tarea', title: 't', starts_at: '2026-11-02T16:00:00Z' }).select('id').single()
    const both = await admin.from('checklist_items').insert({ activity_id: a!.id, campaign_id: campaignId, text: 'x' })
    expect(both.error).not.toBeNull()
    const none = await admin.from('checklist_items').insert({ text: 'x' })
    expect(none.error).not.toBeNull()
  })

  it('no se puede usar una campaña de otra marca', async () => {
    const [a, b] = [await brand(), await brand()]
    const campaignOfB = await campaign(b)
    const { error } = await member.from('ad_plans').insert({ brand_id: a, campaign_id: campaignOfB, name: 'x', objective: 'traffic', budget_mxn: 1, starts_on: '2026-11-05' })
    expect(error).not.toBeNull()
    const noBrand = await member.from('activities').insert({ campaign_id: campaignOfB, kind: 'tarea', title: 'x', starts_at: '2026-11-02T16:00:00Z' })
    expect(noBrand.error).not.toBeNull()
  })

  it('al borrar la campaña, sus elementos se quedan sin campaña', async () => {
    const brandId = await brand()
    const campaignId = await campaign(brandId)
    const { data: ad } = await admin
      .from('ad_plans')
      .insert({ brand_id: brandId, campaign_id: campaignId, name: 'x', objective: 'sales', budget_mxn: 1, starts_on: '2026-11-05' })
      .select('id')
      .single()
    await admin.from('campaigns').delete().eq('id', campaignId)
    const { data } = await admin.from('ad_plans').select('brand_id, campaign_id').eq('id', ad!.id).single()
    expect(data).toEqual({ brand_id: brandId, campaign_id: null })
  })

  it('set_post_campaign liga una publicación ya publicada y rechaza otra marca', async () => {
    const [a, b] = [await brand(), await brand()]
    const campaignOfA = await campaign(a)
    const campaignOfB = await campaign(b)
    const { data: post } = await admin.from('posts').insert({ brand_id: a, base_caption: 'x' }).select('id').single()
    const { data: account } = await admin
      .from('social_accounts')
      .insert({ brand_id: a, network: 'instagram', external_id: randomUUID(), display_name: '@a' })
      .select('id')
      .single()
    await admin.from('post_targets').insert({ post_id: post!.id, brand_id: a, social_account_id: account!.id, format: 'post', status: 'published' })
    const ok = await member.rpc('set_post_campaign', { p_post_id: post!.id, p_campaign_id: campaignOfA })
    expect(ok.error).toBeNull()
    const { data: linked } = await admin.from('posts').select('campaign_id').eq('id', post!.id).single()
    expect(linked!.campaign_id).toBe(campaignOfA)
    const bad = await member.rpc('set_post_campaign', { p_post_id: post!.id, p_campaign_id: campaignOfB })
    expect(bad.error).not.toBeNull()
    const cleared = await member.rpc('set_post_campaign', { p_post_id: post!.id })
    expect(cleared.error).toBeNull()
    const denied = await outsider.rpc('set_post_campaign', { p_post_id: post!.id, p_campaign_id: campaignOfA })
    expect(denied.error).not.toBeNull()
  })

  it('equipo: agregar, renombrar, listar, quitar y no quitarse a sí mismo', async () => {
    const email = `nuevo-${randomUUID().slice(0, 8)}@example.com`
    expect((await member.rpc('add_team_member', { p_email: ` ${email.toUpperCase()} `, p_name: 'Ana' })).error).toBeNull()
    expect((await member.rpc('add_team_member', { p_email: email, p_name: 'Ana Pérez' })).error).toBeNull()
    const { data: team } = await member.rpc('list_team')
    expect(team!.find((m) => m.email === email)).toMatchObject({ display_name: 'Ana Pérez', joined: false })
    expect((await member.rpc('add_team_member', { p_email: 'no-es-correo', p_name: '' })).error).not.toBeNull()
    const { data: { user } } = await member.auth.getUser()
    expect((await member.rpc('remove_team_member', { p_email: user!.email! })).error).not.toBeNull()
    expect((await member.rpc('remove_team_member', { p_email: email })).error).toBeNull()
    const { data: gone } = await admin.from('allowed_emails').select('email').eq('email', email)
    expect(gone).toEqual([])
    expect((await outsider.rpc('add_team_member', { p_email: 'x@example.com', p_name: 'x' })).error).not.toBeNull()
    expect((await outsider.rpc('list_team')).data ?? []).toEqual([])
  })
})
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm test:db`
Expected: los 7 casos de `planning.test.ts` fallan (las tablas no existen; además typecheck de pruebas puede quejarse de tipos, es normal). Las 71 pruebas anteriores siguen pasando.

- [ ] **Step 3: Migración**

`supabase/migrations/20261030000001_planning.sql`:

```sql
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
```

Aplica y regenera tipos:

```bash
supabase migration up
pnpm db:types
```

- [ ] **Step 4: Verificar**

Run: `pnpm test:db && pnpm typecheck`
Expected: 78 pruebas de base de datos pasan (71 + 7); typecheck limpio.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261030000001_planning.sql packages/db/tests/planning.test.ts packages/db/src/types.ts
git commit -m "feat(db): campañas, actividades, anuncios planeados, pendientes y equipo"
```

---

### Task 2: Lógica pura de la planeación

**Files:**
- Create: `apps/web/src/lib/planning/constants.ts`, `constants.test.ts`
- Create: `apps/web/src/lib/planning/schemas.ts`, `schemas.test.ts`
- Create: `apps/web/src/lib/planning/times.ts`, `times.test.ts`
- Create: `apps/web/src/lib/planning/form-values.ts`, `form-values.test.ts`
- Modify: `apps/web/src/lib/time.ts` (agregar `TEAM_TZ`)

- [ ] **Step 1: Pruebas que fallan**

`apps/web/src/lib/planning/constants.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { mxn, parseLayers, toggleLayer } from './constants'

describe('capas y moneda', () => {
  it('sin parámetro se ven todas las capas; valores desconocidos se ignoran', () => {
    expect(parseLayers(undefined)).toEqual(['pub', 'act', 'camp', 'ads'])
    expect(parseLayers('act,ads,xx')).toEqual(['act', 'ads'])
    expect(parseLayers('xx')).toEqual(['pub', 'act', 'camp', 'ads'])
  })
  it('alternar una capa devuelve el valor del parámetro', () => {
    expect(toggleLayer(['pub', 'act', 'camp', 'ads'], 'act')).toBe('pub,camp,ads')
    expect(toggleLayer(['pub'], 'ads')).toBe('pub,ads')
    expect(toggleLayer(['pub'], 'pub')).toBe('pub')
  })
  it('formatea pesos sin decimales', () => {
    expect(mxn(3000)).toBe('$3,000')
    expect(mxn(499.5)).toBe('$500')
  })
})
```

`apps/web/src/lib/planning/times.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { activityTimes, addMinutesToTime, occurrences } from './times'

describe('horas de la planeación', () => {
  it('convierte fecha y hora local a UTC', () => {
    expect(activityTimes({ date: '2026-11-16', allDay: false, startTime: '10:00', endTime: '11:30' }, 'America/Mexico_City'))
      .toEqual({ startsAt: '2026-11-16T16:00:00.000Z', endsAt: '2026-11-16T17:30:00.000Z' })
  })
  it('todo el día empieza a medianoche local y no tiene fin', () => {
    expect(activityTimes({ date: '2026-11-16', allDay: true, startTime: '10:00', endTime: '11:00' }, 'America/Mexico_City'))
      .toEqual({ startsAt: '2026-11-16T06:00:00.000Z', endsAt: null })
  })
  it('rechaza un fin antes del inicio', () => {
    expect(activityTimes({ date: '2026-11-16', allDay: false, startTime: '10:00', endTime: '09:00' }, 'America/Mexico_City'))
      .toEqual({ error: 'La hora de fin es antes del inicio.' })
  })
  it('atajos de duración sin pasar de 23:59', () => {
    expect(addMinutesToTime('10:00', 30)).toBe('10:30')
    expect(addMinutesToTime('10:45', 120)).toBe('12:45')
    expect(addMinutesToTime('23:30', 60)).toBe('23:59')
  })
  it('sin repetición: solo si cae en el rango', () => {
    const a = { startsAt: '2026-11-16T16:00:00.000Z', recurrence: 'none' as const, recurrenceUntil: null }
    expect(occurrences(a, '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z', 'America/Mexico_City')).toEqual(['2026-11-16T16:00:00.000Z'])
    expect(occurrences(a, '2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z', 'America/Mexico_City')).toEqual([])
  })
  it('semanal conserva la hora local aunque cambie el horario (Nueva York, noviembre)', () => {
    const a = { startsAt: '2026-10-26T14:00:00.000Z', recurrence: 'weekly' as const, recurrenceUntil: '2026-11-09' }
    expect(occurrences(a, '2026-10-01T00:00:00Z', '2026-12-01T00:00:00Z', 'America/New_York')).toEqual([
      '2026-10-26T14:00:00.000Z',
      '2026-11-02T15:00:00.000Z',
      '2026-11-09T15:00:00.000Z',
    ])
  })
  it('una serie diaria vieja aparece en el rango actual', () => {
    const a = { startsAt: '2023-01-01T16:00:00.000Z', recurrence: 'daily' as const, recurrenceUntil: null }
    const list = occurrences(a, '2026-11-01T06:00:00Z', '2026-11-04T06:00:00Z', 'America/Mexico_City')
    expect(list).toEqual(['2026-11-01T16:00:00.000Z', '2026-11-02T16:00:00.000Z', '2026-11-03T16:00:00.000Z'])
  })
  it('mensual el día 31 cae en el último día de los meses cortos', () => {
    const a = { startsAt: '2026-01-31T16:00:00.000Z', recurrence: 'monthly' as const, recurrenceUntil: null }
    expect(occurrences(a, '2026-02-01T00:00:00Z', '2026-03-01T00:00:00Z', 'America/Mexico_City')).toEqual(['2026-02-28T16:00:00.000Z'])
  })
})
```

`apps/web/src/lib/planning/schemas.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { activitySchema, adSchema, campaignSchema } from './schemas'

const activity = {
  id: '', kind: 'junta', title: ' Arranque ', date: '2026-11-16', allDay: false, startTime: '10:00', endTime: '11:00',
  recurrence: 'none', recurrenceUntil: '', brandId: '', campaignId: '', location: '', color: '', assignees: [], notes: '',
  checklist: [{ text: 'Oferta', done: false, assignee: '' }],
}
const brandId = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

describe('validación de la planeación', () => {
  it('actividad válida: recorta el título y convierte vacíos en null', () => {
    const r = activitySchema.parse(activity)
    expect(r).toMatchObject({ id: null, title: 'Arranque', brandId: null, campaignId: null, color: null, recurrenceUntil: null })
    expect(r.checklist[0]).toEqual({ text: 'Oferta', done: false, assignee: null })
  })
  it('actividad sin título o con campaña sin marca no pasa', () => {
    expect(activitySchema.safeParse({ ...activity, title: '  ' }).success).toBe(false)
    expect(activitySchema.safeParse({ ...activity, campaignId: brandId }).success).toBe(false)
  })
  it('campaña: fin después del inicio y presupuesto opcional', () => {
    const base = { id: '', brandId, name: 'Buen Fin', objective: '', startsOn: '2026-11-13', endsOn: '2026-11-20', budget: '', status: 'planned', color: '', notes: '', checklist: [] }
    expect(campaignSchema.parse(base).budget).toBeNull()
    expect(campaignSchema.parse({ ...base, budget: '5000.50' }).budget).toBe(5000.5)
    expect(campaignSchema.safeParse({ ...base, endsOn: '2026-11-01' }).success).toBe(false)
    expect(campaignSchema.safeParse({ ...base, brandId: '' }).success).toBe(false)
  })
  it('anuncio: presupuesto obligatorio y enlace https', () => {
    const base = { id: '', brandId, campaignId: '', name: 'Leads', objective: 'leads', budgetType: 'daily', budget: '300', startsOn: '2026-11-05', endsOn: '', status: 'planned', adsManagerUrl: '', notes: '', checklist: [] }
    expect(adSchema.parse(base)).toMatchObject({ budget: 300, endsOn: null, adsManagerUrl: '' })
    expect(adSchema.safeParse({ ...base, budget: '' }).success).toBe(false)
    expect(adSchema.safeParse({ ...base, adsManagerUrl: 'http://x' }).success).toBe(false)
    expect(adSchema.safeParse({ ...base, adsManagerUrl: 'https://adsmanager.facebook.com/x' }).success).toBe(true)
  })
})
```

`apps/web/src/lib/planning/form-values.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { activityToForm, newActivityForm, newAdForm, newCampaignForm } from './form-values'

describe('valores iniciales de las ventanas', () => {
  it('actividad nueva con fecha y marca', () => {
    expect(newActivityForm('2026-11-16', 'b1')).toMatchObject({ id: '', date: '2026-11-16', startTime: '10:00', endTime: '11:00', brandId: 'b1', kind: 'junta', checklist: [] })
  })
  it('actividad guardada a valores del formulario en su zona', () => {
    const form = activityToForm(
      {
        id: 'a1', brand_id: null, campaign_id: null, kind: 'grabacion', title: 'Reels', starts_at: '2026-11-17T22:00:00Z', ends_at: '2026-11-17T23:30:00Z',
        all_day: false, recurrence: 'weekly', recurrence_until: '2026-12-31', location: 'Estudio', color: '#0057AD', assignees: ['a@x.com'], notes: 'n',
      },
      [{ id: 'c1', text: 'Guion', done: true, assignee: null }],
      'America/Mexico_City',
    )
    expect(form).toMatchObject({ id: 'a1', date: '2026-11-17', startTime: '16:00', endTime: '17:30', recurrenceUntil: '2026-12-31', brandId: '', campaignId: '', color: '#0057AD' })
    expect(form.checklist).toEqual([{ key: 'c1', text: 'Guion', done: true, assignee: null }])
  })
  it('campaña y anuncio nuevos', () => {
    expect(newCampaignForm('2026-11-13', 'b1')).toMatchObject({ startsOn: '2026-11-13', endsOn: '2026-11-19', brandId: 'b1', status: 'planned' })
    expect(newAdForm('2026-11-13', '')).toMatchObject({ startsOn: '2026-11-13', budgetType: 'daily', objective: 'leads', status: 'planned' })
  })
})
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @programador/web test -- src/lib/planning`
Expected: FAIL (no existen los módulos).

- [ ] **Step 3: Implementación**

En `apps/web/src/lib/time.ts` agrega al inicio, después de los imports:

```ts
/** Zona del equipo: la usan el calendario sin marca y las actividades sin marca. */
export const TEAM_TZ = 'America/Mexico_City'
```

`apps/web/src/lib/planning/constants.ts`:

```ts
import type { Tone } from '@/lib/ui/tone'

export type ActivityKind = 'junta' | 'grabacion' | 'tarea'
export type Recurrence = 'none' | 'daily' | 'weekly' | 'biweekly' | 'monthly'
export type CampaignStatus = 'planned' | 'active' | 'finished'
export type AdObjective = 'awareness' | 'traffic' | 'engagement' | 'leads' | 'sales'
export type AdBudgetType = 'daily' | 'total'
export type AdStatus = 'planned' | 'in_review' | 'active' | 'paused' | 'finished'

export const ACTIVITY_KINDS: ActivityKind[] = ['junta', 'grabacion', 'tarea']
export const ACTIVITY_KIND_LABEL: Record<ActivityKind, string> = { junta: 'Junta', grabacion: 'Grabación', tarea: 'Tarea' }

export const RECURRENCES: Recurrence[] = ['none', 'daily', 'weekly', 'biweekly', 'monthly']
export const RECURRENCE_LABEL: Record<Recurrence, string> = {
  none: 'No se repite',
  daily: 'Diario',
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
}

export const CAMPAIGN_STATUSES: CampaignStatus[] = ['planned', 'active', 'finished']
export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = { planned: 'Planeada', active: 'Activa', finished: 'Terminada' }
export const CAMPAIGN_STATUS_TONE: Record<CampaignStatus, Tone> = { planned: 'neutral', active: 'success', finished: 'info' }

export const AD_OBJECTIVES: AdObjective[] = ['awareness', 'traffic', 'engagement', 'leads', 'sales']
export const AD_OBJECTIVE_LABEL: Record<AdObjective, string> = {
  awareness: 'Reconocimiento',
  traffic: 'Tráfico',
  engagement: 'Interacción',
  leads: 'Clientes potenciales',
  sales: 'Ventas',
}
export const AD_BUDGET_LABEL: Record<AdBudgetType, string> = { daily: 'Diario', total: 'Total' }
export const AD_STATUSES: AdStatus[] = ['planned', 'in_review', 'active', 'paused', 'finished']
export const AD_STATUS_LABEL: Record<AdStatus, string> = {
  planned: 'Planeado',
  in_review: 'En revisión',
  active: 'Activo',
  paused: 'Pausado',
  finished: 'Terminado',
}
export const AD_STATUS_TONE: Record<AdStatus, Tone> = { planned: 'neutral', in_review: 'active', active: 'success', paused: 'neutral', finished: 'info' }

/** Colores que ofrece la planeación ("Auto" = el de la marca). */
export const PLANNING_COLORS = ['#F04DA1', '#FFCA3D', '#0057AD', '#5FAE4F', '#8B5CF6', '#14B8A6']
/** Color de lo que no tiene marca ni color propio. */
export const NEUTRAL_COLOR = '#9E9EAC'

export type Layer = 'pub' | 'act' | 'camp' | 'ads'
export const LAYERS: Layer[] = ['pub', 'act', 'camp', 'ads']
export const LAYER_LABEL: Record<Layer, string> = { pub: 'Publicaciones', act: 'Actividades', camp: 'Campañas', ads: 'Anuncios' }

/** Capas visibles a partir del parámetro `capas`; vacío o inválido = todas. */
export function parseLayers(value: string | undefined): Layer[] {
  const picked = (value ?? '').split(',').filter((l): l is Layer => (LAYERS as string[]).includes(l))
  return picked.length ? LAYERS.filter((l) => picked.includes(l)) : [...LAYERS]
}

/** Valor del parámetro `capas` al prender o apagar una capa (siempre queda al menos una). */
export function toggleLayer(current: Layer[], layer: Layer): string {
  const next = current.includes(layer) ? current.filter((l) => l !== layer) : [...current, layer]
  return LAYERS.filter((l) => (next.length ? next : current).includes(l)).join(',')
}

export function mxn(amount: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 }).format(amount)
}
```

`apps/web/src/lib/planning/times.ts`:

```ts
import { TZDate } from '@date-fns/tz'
import { addDays, addMonths, addWeeks } from 'date-fns'
import { brandLocalToUtc } from '@/lib/time'
import type { Recurrence } from './constants'

/** Fecha y horas locales del formulario → instantes UTC. */
export function activityTimes(
  v: { date: string; allDay: boolean; startTime: string; endTime: string },
  tz: string,
): { startsAt: string; endsAt: string | null } | { error: string } {
  const startsAt = new Date(brandLocalToUtc(`${v.date}T${v.allDay ? '00:00' : v.startTime}`, tz)).toISOString()
  if (v.allDay || !v.endTime) return { startsAt, endsAt: null }
  const endsAt = new Date(brandLocalToUtc(`${v.date}T${v.endTime}`, tz)).toISOString()
  if (endsAt < startsAt) return { error: 'La hora de fin es antes del inicio.' }
  return { startsAt, endsAt }
}

/** 'HH:mm' + minutos, sin pasar de 23:59 (la actividad no cruza de día). */
export function addMinutesToTime(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number)
  const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

const STEP: Record<Exclude<Recurrence, 'none'>, (d: TZDate, n: number) => Date> = {
  daily: (d, n) => addDays(d, n),
  weekly: (d, n) => addWeeks(d, n),
  biweekly: (d, n) => addWeeks(d, 2 * n),
  monthly: (d, n) => addMonths(d, n),
}
const APPROX_DAYS: Record<Exclude<Recurrence, 'none'>, number> = { daily: 1, weekly: 7, biweekly: 14, monthly: 31 }
const DAY_MS = 86_400_000

/**
 * Inicios (UTC) de una actividad dentro de [fromIso, toIso). Cada repetición se calcula desde el inicio
 * original en la zona de la actividad, así conserva la hora local aunque cambie el horario de verano.
 */
export function occurrences(
  a: { startsAt: string; recurrence: Recurrence; recurrenceUntil: string | null },
  fromIso: string,
  toIso: string,
  tz: string,
): string[] {
  const from = Date.parse(fromIso)
  const to = Date.parse(toIso)
  const startMs = Date.parse(a.startsAt)
  if (a.recurrence === 'none') return startMs >= from && startMs < to ? [new Date(startMs).toISOString()] : []

  const start = new TZDate(startMs, tz)
  const until = a.recurrenceUntil ? Date.parse(brandLocalToUtc(`${a.recurrenceUntil}T23:59`, tz)) : Infinity
  const step = STEP[a.recurrence]
  // Saltar directo cerca del rango (subestimando) para no recorrer años de repeticiones.
  const first = Math.max(0, Math.floor((from - startMs) / (APPROX_DAYS[a.recurrence] * DAY_MS)) - 2)
  const out: string[] = []
  for (let n = first; n < first + 500; n++) {
    const t = step(start, n).getTime()
    if (t >= to || t > until) break
    if (t >= from) out.push(new Date(t).toISOString())
  }
  return out
}
```

Si `brandLocalToUtc` ya devuelve un ISO con milisegundos, `new Date(...).toISOString()` lo deja igual; si no, lo normaliza (las pruebas esperan `.000Z`).

`apps/web/src/lib/planning/schemas.ts`:

```ts
import { z } from 'zod'
import { AD_OBJECTIVES, AD_STATUSES, ACTIVITY_KINDS, CAMPAIGN_STATUSES, RECURRENCES } from './constants'

const optionalId = z.union([z.literal(''), z.uuid()]).transform((v) => v || null)
const optionalColor = z.union([z.literal(''), z.string().regex(/^#[0-9A-Fa-f]{6}$/)]).transform((v) => v || null)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida.')
const optionalDay = z.union([z.literal(''), day]).transform((v) => v || null)
const time = z.string().regex(/^\d{2}:\d{2}$/, 'Hora inválida.')
const notes = z.string().max(20000, 'Las notas son demasiado largas.')

export const checklistSchema = z
  .array(
    z.object({
      text: z.string().trim().min(1).max(300, 'Un pendiente es demasiado largo.'),
      done: z.boolean(),
      assignee: z.union([z.literal(''), z.email()]).nullable().transform((v) => v || null),
    }),
  )
  .max(100, 'Máximo 100 pendientes.')

export const activitySchema = z
  .object({
    id: optionalId,
    kind: z.enum(ACTIVITY_KINDS),
    title: z.string().trim().min(1, 'Ponle un título.').max(120, 'Máximo 120 caracteres.'),
    date: day,
    allDay: z.boolean(),
    startTime: time,
    endTime: z.union([z.literal(''), time]),
    recurrence: z.enum(RECURRENCES),
    recurrenceUntil: optionalDay,
    brandId: optionalId,
    campaignId: optionalId,
    location: z.string().trim().max(500, 'El lugar es demasiado largo.'),
    color: optionalColor,
    assignees: z.array(z.email()).max(20),
    notes,
    checklist: checklistSchema,
  })
  .refine((v) => !v.campaignId || v.brandId, { message: 'Elige la marca de la campaña.', path: ['campaignId'] })
  .refine((v) => !v.recurrenceUntil || v.recurrenceUntil >= v.date, { message: 'La repetición termina antes de empezar.', path: ['recurrenceUntil'] })

const money = z.string().trim().regex(/^\d+(\.\d{1,2})?$/, 'Escribe un monto válido, por ejemplo 3000.')

export const campaignSchema = z
  .object({
    id: optionalId,
    brandId: z.uuid('Elige una marca.'),
    name: z.string().trim().min(1, 'Ponle nombre a la campaña.').max(80, 'Máximo 80 caracteres.'),
    objective: z.string().trim().max(500, 'El objetivo es demasiado largo.'),
    startsOn: day,
    endsOn: day,
    budget: z.union([z.literal(''), money]).transform((v) => (v === '' ? null : Number(v))),
    status: z.enum(CAMPAIGN_STATUSES),
    color: optionalColor,
    notes,
    checklist: checklistSchema,
  })
  .refine((v) => v.endsOn >= v.startsOn, { message: 'La campaña termina antes de empezar.', path: ['endsOn'] })

export const adSchema = z
  .object({
    id: optionalId,
    brandId: z.uuid('Elige una marca.'),
    campaignId: optionalId,
    name: z.string().trim().min(1, 'Ponle nombre al anuncio.').max(120, 'Máximo 120 caracteres.'),
    objective: z.enum(AD_OBJECTIVES),
    budgetType: z.enum(['daily', 'total']),
    budget: money.transform(Number),
    startsOn: day,
    endsOn: optionalDay,
    status: z.enum(AD_STATUSES),
    adsManagerUrl: z.union([z.literal(''), z.string().trim().regex(/^https:\/\/\S+$/, 'El enlace debe empezar con https://')]),
    notes,
    checklist: checklistSchema,
  })
  .refine((v) => !v.endsOn || v.endsOn >= v.startsOn, { message: 'El anuncio termina antes de empezar.', path: ['endsOn'] })

export type ActivityInput = z.input<typeof activitySchema>
export type CampaignInput = z.input<typeof campaignSchema>
export type AdInput = z.input<typeof adSchema>
export type ChecklistInput = z.input<typeof checklistSchema>
```

Si zod 4 no acepta `z.uuid('mensaje')` o `z.enum(arreglo)` con esos tipos, usa la forma equivalente de zod 4 (`z.uuid({ message })`, `z.enum([...] as const)`) sin cambiar el comportamiento.

`apps/web/src/lib/planning/form-values.ts`:

```ts
import { shiftDay, utcToBrandLocal } from '@/lib/time'
import type { ActivityKind, AdBudgetType, AdObjective, AdStatus, CampaignStatus, Recurrence } from './constants'

/** Pendiente en el formulario (key estable para React). */
export interface ChecklistDraft {
  key: string
  text: string
  done: boolean
  assignee: string | null
}

export interface ActivityForm {
  id: string
  kind: ActivityKind
  title: string
  date: string
  allDay: boolean
  startTime: string
  endTime: string
  recurrence: Recurrence
  recurrenceUntil: string
  brandId: string
  campaignId: string
  location: string
  color: string
  assignees: string[]
  notes: string
  checklist: ChecklistDraft[]
}

export interface CampaignForm {
  id: string
  brandId: string
  name: string
  objective: string
  startsOn: string
  endsOn: string
  budget: string
  status: CampaignStatus
  color: string
  notes: string
  checklist: ChecklistDraft[]
}

export interface AdForm {
  id: string
  brandId: string
  campaignId: string
  name: string
  objective: AdObjective
  budgetType: AdBudgetType
  budget: string
  startsOn: string
  endsOn: string
  status: AdStatus
  adsManagerUrl: string
  notes: string
  checklist: ChecklistDraft[]
}

export interface ChecklistRow {
  id: string
  text: string
  done: boolean
  assignee: string | null
}

const toDrafts = (rows: ChecklistRow[]): ChecklistDraft[] => rows.map((r) => ({ key: r.id, text: r.text, done: r.done, assignee: r.assignee }))

export function newActivityForm(date: string, brandId: string): ActivityForm {
  return {
    id: '', kind: 'junta', title: '', date, allDay: false, startTime: '10:00', endTime: '11:00', recurrence: 'none', recurrenceUntil: '',
    brandId, campaignId: '', location: '', color: '', assignees: [], notes: '', checklist: [],
  }
}

export function activityToForm(
  a: {
    id: string; brand_id: string | null; campaign_id: string | null; kind: ActivityKind; title: string; starts_at: string; ends_at: string | null
    all_day: boolean; recurrence: Recurrence; recurrence_until: string | null; location: string; color: string | null; assignees: string[]; notes: string
  },
  checklist: ChecklistRow[],
  tz: string,
): ActivityForm {
  const start = utcToBrandLocal(a.starts_at, tz)
  const end = a.ends_at ? utcToBrandLocal(a.ends_at, tz) : ''
  return {
    id: a.id, kind: a.kind, title: a.title, date: start.slice(0, 10), allDay: a.all_day,
    startTime: a.all_day ? '10:00' : start.slice(11, 16), endTime: end ? end.slice(11, 16) : '',
    recurrence: a.recurrence, recurrenceUntil: a.recurrence_until ?? '', brandId: a.brand_id ?? '', campaignId: a.campaign_id ?? '',
    location: a.location, color: a.color ?? '', assignees: a.assignees, notes: a.notes, checklist: toDrafts(checklist),
  }
}

export function newCampaignForm(date: string, brandId: string): CampaignForm {
  return { id: '', brandId, name: '', objective: '', startsOn: date, endsOn: shiftDay(date, 6), budget: '', status: 'planned', color: '', notes: '', checklist: [] }
}

export function campaignToForm(
  c: { id: string; brand_id: string; name: string; objective: string; starts_on: string; ends_on: string; budget_mxn: number | null; status: CampaignStatus; color: string | null; notes: string },
  checklist: ChecklistRow[],
): CampaignForm {
  return {
    id: c.id, brandId: c.brand_id, name: c.name, objective: c.objective, startsOn: c.starts_on, endsOn: c.ends_on,
    budget: c.budget_mxn === null ? '' : String(c.budget_mxn), status: c.status, color: c.color ?? '', notes: c.notes, checklist: toDrafts(checklist),
  }
}

export function newAdForm(date: string, brandId: string): AdForm {
  return {
    id: '', brandId, campaignId: '', name: '', objective: 'leads', budgetType: 'daily', budget: '', startsOn: date, endsOn: '',
    status: 'planned', adsManagerUrl: '', notes: '', checklist: [],
  }
}

export function adToForm(
  a: {
    id: string; brand_id: string; campaign_id: string | null; name: string; objective: AdObjective; budget_type: AdBudgetType; budget_mxn: number
    starts_on: string; ends_on: string | null; status: AdStatus; ads_manager_url: string; notes: string
  },
  checklist: ChecklistRow[],
): AdForm {
  return {
    id: a.id, brandId: a.brand_id, campaignId: a.campaign_id ?? '', name: a.name, objective: a.objective, budgetType: a.budget_type,
    budget: String(a.budget_mxn), startsOn: a.starts_on, endsOn: a.ends_on ?? '', status: a.status, adsManagerUrl: a.ads_manager_url,
    notes: a.notes, checklist: toDrafts(checklist),
  }
}
```

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck`
Expected: 56 + 3 (capas) + 8 (horas) + 4 (validación) + 3 (valores) = 74 pasan; typecheck limpio. Si `mxn` devuelve otra forma del símbolo en tu Node (por ejemplo `MX$`), ajusta `currencyDisplay` hasta que salga `$3,000`; no cambies la prueba.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/planning apps/web/src/lib/time.ts
git commit -m "feat(web): lógica de la planeación (capas, validación, horas y repeticiones)"
```

---

### Task 3: Consultas y acciones

**Files:**
- Create: `apps/web/src/lib/planning/queries.ts`
- Create: `apps/web/src/app/(app)/planning/actions.ts`
- Modify: `apps/web/src/lib/posts/errors.ts` (mensajes nuevos)

- [ ] **Step 1: Mensajes de error**

En `apps/web/src/lib/posts/errors.ts`, agrega al objeto `MESSAGES`:

```ts
  invalid_email: 'Ese correo no es válido.',
  cannot_remove_self: 'No puedes quitarte acceso a ti.',
```

- [ ] **Step 2: Consultas**

`apps/web/src/lib/planning/queries.ts`:

```ts
import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { loadBrands } from '@/lib/posts/queries'
import { TEAM_TZ } from '@/lib/time'
import { NEUTRAL_COLOR, type ActivityKind, type AdBudgetType, type AdObjective, type AdStatus, type CampaignStatus, type Recurrence } from './constants'
import type { ChecklistRow } from './form-values'
import { occurrences } from './times'

export interface TeamMember { email: string; name: string; joined: boolean }

export async function loadTeam(): Promise<TeamMember[]> {
  const supabase = await createClient()
  const { data } = await supabase.rpc('list_team')
  return (data ?? []).map((m) => ({ email: m.email, name: m.display_name, joined: m.joined }))
}

export interface CampaignOption { id: string; brand_id: string; name: string }

export async function loadCampaignOptions(brandId?: string): Promise<CampaignOption[]> {
  const supabase = await createClient()
  let query = supabase.from('campaigns').select('id, brand_id, name').order('starts_on', { ascending: false }).limit(200)
  if (brandId) query = query.eq('brand_id', brandId)
  const { data } = await query
  return data ?? []
}

type Parent = 'activity_id' | 'campaign_id' | 'ad_plan_id'
async function loadChecklist(column: Parent, id: string): Promise<ChecklistRow[]> {
  const supabase = await createClient()
  const { data } = await supabase.from('checklist_items').select('id, text, done, assignee').eq(column, id).order('position')
  return data ?? []
}

const ACTIVITY_COLUMNS = 'id, brand_id, campaign_id, kind, title, starts_at, ends_at, all_day, recurrence, recurrence_until, location, color, assignees, notes'
export interface ActivityRow {
  id: string; brand_id: string | null; campaign_id: string | null; kind: ActivityKind; title: string; starts_at: string; ends_at: string | null
  all_day: boolean; recurrence: Recurrence; recurrence_until: string | null; location: string; color: string | null; assignees: string[]; notes: string
}

export async function loadActivity(id: string): Promise<{ activity: ActivityRow; checklist: ChecklistRow[]; tz: string } | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('activities').select(ACTIVITY_COLUMNS).eq('id', id).maybeSingle()
  if (!data) return null
  const activity = data as ActivityRow
  let tz = TEAM_TZ
  if (activity.brand_id) {
    const { data: brand } = await supabase.from('brands').select('timezone').eq('id', activity.brand_id).maybeSingle()
    tz = brand?.timezone ?? TEAM_TZ
  }
  return { activity, checklist: await loadChecklist('activity_id', id), tz }
}

const CAMPAIGN_COLUMNS = 'id, brand_id, name, objective, starts_on, ends_on, budget_mxn, status, color, notes'
export interface CampaignRow {
  id: string; brand_id: string; name: string; objective: string; starts_on: string; ends_on: string; budget_mxn: number | null
  status: CampaignStatus; color: string | null; notes: string
}
export interface CampaignContents {
  posts: { id: string; caption: string; scheduledAt: string | null }[]
  activities: { id: string; title: string; startsAt: string }[]
  ads: { id: string; name: string; startsOn: string; budgetMxn: number; budgetType: AdBudgetType }[]
}

export async function loadCampaign(id: string): Promise<{ campaign: CampaignRow; checklist: ChecklistRow[]; contents: CampaignContents } | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('campaigns').select(CAMPAIGN_COLUMNS).eq('id', id).maybeSingle()
  if (!data) return null
  const [checklist, posts, activities, ads] = await Promise.all([
    loadChecklist('campaign_id', id),
    supabase.from('posts').select('id, base_caption, scheduled_at').eq('campaign_id', id).order('scheduled_at'),
    supabase.from('activities').select('id, title, starts_at').eq('campaign_id', id).order('starts_at'),
    supabase.from('ad_plans').select('id, name, starts_on, budget_mxn, budget_type').eq('campaign_id', id).order('starts_on'),
  ])
  return {
    campaign: { ...(data as CampaignRow), budget_mxn: data.budget_mxn === null ? null : Number(data.budget_mxn) },
    checklist,
    contents: {
      posts: (posts.data ?? []).map((p) => ({ id: p.id, caption: p.base_caption, scheduledAt: p.scheduled_at })),
      activities: (activities.data ?? []).map((a) => ({ id: a.id, title: a.title, startsAt: a.starts_at })),
      ads: (ads.data ?? []).map((a) => ({ id: a.id, name: a.name, startsOn: a.starts_on, budgetMxn: Number(a.budget_mxn), budgetType: a.budget_type })),
    },
  }
}

const AD_COLUMNS = 'id, brand_id, campaign_id, name, objective, budget_type, budget_mxn, starts_on, ends_on, status, ads_manager_url, notes'
export interface AdRow {
  id: string; brand_id: string; campaign_id: string | null; name: string; objective: AdObjective; budget_type: AdBudgetType; budget_mxn: number
  starts_on: string; ends_on: string | null; status: AdStatus; ads_manager_url: string; notes: string
}

export async function loadAd(id: string): Promise<{ ad: AdRow; checklist: ChecklistRow[] } | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('ad_plans').select(AD_COLUMNS).eq('id', id).maybeSingle()
  if (!data) return null
  return { ad: { ...(data as AdRow), budget_mxn: Number(data.budget_mxn) }, checklist: await loadChecklist('ad_plan_id', id) }
}

export interface ActivityOccurrence { id: string; kind: ActivityKind; title: string; startsAt: string; allDay: boolean; color: string; tz: string }
export interface CampaignBar { id: string; name: string; color: string; startsOn: string; endsOn: string }
export interface AdChip { id: string; name: string; startsOn: string; budgetMxn: number; budgetType: AdBudgetType; status: AdStatus }
export interface PlanningCalendar { activities: ActivityOccurrence[]; campaigns: CampaignBar[]; ads: AdChip[] }

/**
 * Planeación visible en el calendario. fromIso/toIso: rango UTC (con margen); fromDay/toDay: días de la cuadrícula.
 * Con marca filtrada, las actividades sin marca se siguen viendo.
 */
export async function loadPlanning(opts: {
  fromIso: string; toIso: string; fromDay: string; toDay: string; brandId?: string
  include: { activities: boolean; campaigns: boolean; ads: boolean }
}): Promise<PlanningCalendar> {
  const supabase = await createClient()
  const brands = new Map((await loadBrands()).map((b) => [b.id, b]))
  const brandColor = (id: string | null) => (id ? brands.get(id)?.color : undefined) ?? NEUTRAL_COLOR

  const activitiesQuery = async () => {
    let q = supabase
      .from('activities')
      .select('id, brand_id, kind, title, starts_at, all_day, recurrence, recurrence_until, color')
      .lt('starts_at', opts.toIso)
      .or(`recurrence.neq.none,starts_at.gte.${opts.fromIso}`)
    if (opts.brandId) q = q.or(`brand_id.eq.${opts.brandId},brand_id.is.null`)
    const { data } = await q
    return (data ?? []).flatMap((a) => {
      const tz = (a.brand_id && brands.get(a.brand_id)?.timezone) || TEAM_TZ
      return occurrences({ startsAt: a.starts_at, recurrence: a.recurrence, recurrenceUntil: a.recurrence_until }, opts.fromIso, opts.toIso, tz).map((startsAt) => ({
        id: a.id, kind: a.kind, title: a.title, startsAt, allDay: a.all_day, color: a.color ?? brandColor(a.brand_id), tz,
      }))
    })
  }
  const campaignsQuery = async () => {
    let q = supabase.from('campaigns').select('id, brand_id, name, color, starts_on, ends_on').lte('starts_on', opts.toDay).gte('ends_on', opts.fromDay)
    if (opts.brandId) q = q.eq('brand_id', opts.brandId)
    const { data } = await q
    return (data ?? []).map((c) => ({ id: c.id, name: c.name, color: c.color ?? brandColor(c.brand_id), startsOn: c.starts_on, endsOn: c.ends_on }))
  }
  const adsQuery = async () => {
    let q = supabase.from('ad_plans').select('id, name, starts_on, budget_mxn, budget_type, status').gte('starts_on', opts.fromDay).lte('starts_on', opts.toDay)
    if (opts.brandId) q = q.eq('brand_id', opts.brandId)
    const { data } = await q
    return (data ?? []).map((a) => ({ id: a.id, name: a.name, startsOn: a.starts_on, budgetMxn: Number(a.budget_mxn), budgetType: a.budget_type, status: a.status }))
  }

  const [activities, campaigns, ads] = await Promise.all([
    opts.include.activities ? activitiesQuery() : [],
    opts.include.campaigns ? campaignsQuery() : [],
    opts.include.ads ? adsQuery() : [],
  ])
  return { activities, campaigns, ads }
}
```

Si los tipos generados de Supabase no permiten los casts (`as ActivityRow`, etc.), ajústalos a los tipos reales de `packages/db/src/types.ts` sin cambiar la forma de los objetos que devuelve cada función.

- [ ] **Step 3: Acciones**

`apps/web/src/app/(app)/planning/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import type { z } from 'zod'
import { activitySchema, adSchema, campaignSchema, checklistSchema, type ActivityInput, type AdInput, type CampaignInput } from '@/lib/planning/schemas'
import { activityTimes } from '@/lib/planning/times'
import { TEAM_TZ } from '@/lib/time'
import { createClient } from '@/lib/supabase/server'

export type PlanningResult = { ok: true; id: string } | { ok: false; error: string }

const firstError = (error: z.ZodError) => error.issues[0]?.message ?? 'Revisa los datos.'
type Parent = 'activity_id' | 'campaign_id' | 'ad_plan_id'

/** Los pendientes se guardan reemplazando la lista completa del elemento. */
async function replaceChecklist(parent: Parent, id: string, items: z.output<typeof checklistSchema>): Promise<boolean> {
  const supabase = await createClient()
  const { error: deleteError } = await supabase.from('checklist_items').delete().eq(parent, id)
  if (deleteError) return false
  if (!items.length) return true
  const { error } = await supabase.from('checklist_items').insert(
    items.map((item, position) => ({
      activity_id: parent === 'activity_id' ? id : null,
      campaign_id: parent === 'campaign_id' ? id : null,
      ad_plan_id: parent === 'ad_plan_id' ? id : null,
      text: item.text,
      done: item.done,
      assignee: item.assignee,
      position,
    })),
  )
  return !error
}

function done(id: string): PlanningResult {
  revalidatePath('/calendar')
  return { ok: true, id }
}

export async function saveActivity(input: ActivityInput): Promise<PlanningResult> {
  const parsed = activitySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) }
  const v = parsed.data
  const supabase = await createClient()
  let tz = TEAM_TZ
  if (v.brandId) {
    const { data: brand } = await supabase.from('brands').select('timezone').eq('id', v.brandId).maybeSingle()
    if (!brand) return { ok: false, error: 'Marca no encontrada.' }
    tz = brand.timezone
  }
  const times = activityTimes(v, tz)
  if ('error' in times) return { ok: false, error: times.error }
  const row = {
    brand_id: v.brandId, campaign_id: v.campaignId, kind: v.kind, title: v.title, starts_at: times.startsAt, ends_at: times.endsAt,
    all_day: v.allDay, recurrence: v.recurrence, recurrence_until: v.recurrence === 'none' ? null : v.recurrenceUntil,
    location: v.location, color: v.color, assignees: v.assignees, notes: v.notes,
  }
  const { data, error } = v.id
    ? await supabase.from('activities').update(row).eq('id', v.id).select('id').single()
    : await supabase.from('activities').insert(row).select('id').single()
  if (error || !data) return { ok: false, error: 'No se pudo guardar la actividad.' }
  if (!(await replaceChecklist('activity_id', data.id, v.checklist))) return { ok: false, error: 'Se guardó la actividad, pero no sus pendientes.' }
  return done(data.id)
}

export async function saveCampaign(input: CampaignInput): Promise<PlanningResult> {
  const parsed = campaignSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) }
  const v = parsed.data
  const supabase = await createClient()
  const row = {
    brand_id: v.brandId, name: v.name, objective: v.objective, starts_on: v.startsOn, ends_on: v.endsOn,
    budget_mxn: v.budget, status: v.status, color: v.color, notes: v.notes,
  }
  const { data, error } = v.id
    ? await supabase.from('campaigns').update(row).eq('id', v.id).select('id').single()
    : await supabase.from('campaigns').insert(row).select('id').single()
  if (error || !data) return { ok: false, error: 'No se pudo guardar la campaña. Si cambiaste la marca, primero quita lo que ya tiene ligado.' }
  if (!(await replaceChecklist('campaign_id', data.id, v.checklist))) return { ok: false, error: 'Se guardó la campaña, pero no sus pendientes.' }
  return done(data.id)
}

export async function saveAd(input: AdInput): Promise<PlanningResult> {
  const parsed = adSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) }
  const v = parsed.data
  const supabase = await createClient()
  const row = {
    brand_id: v.brandId, campaign_id: v.campaignId, name: v.name, objective: v.objective, budget_type: v.budgetType, budget_mxn: v.budget,
    starts_on: v.startsOn, ends_on: v.endsOn, status: v.status, ads_manager_url: v.adsManagerUrl, notes: v.notes,
  }
  const { data, error } = v.id
    ? await supabase.from('ad_plans').update(row).eq('id', v.id).select('id').single()
    : await supabase.from('ad_plans').insert(row).select('id').single()
  if (error || !data) return { ok: false, error: 'No se pudo guardar el anuncio.' }
  if (!(await replaceChecklist('ad_plan_id', data.id, v.checklist))) return { ok: false, error: 'Se guardó el anuncio, pero no sus pendientes.' }
  return done(data.id)
}

async function remove(table: 'activities' | 'campaigns' | 'ad_plans', id: string): Promise<PlanningResult> {
  const supabase = await createClient()
  const { error } = await supabase.from(table).delete().eq('id', id)
  return error ? { ok: false, error: 'No se pudo borrar.' } : done(id)
}

export async function deleteActivity(id: string) {
  return remove('activities', id)
}
export async function deleteCampaign(id: string) {
  return remove('campaigns', id)
}
export async function deleteAd(id: string) {
  return remove('ad_plans', id)
}
```

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: 74 pasan; typecheck limpio; lint sin errores.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/planning/queries.ts "apps/web/src/app/(app)/planning/actions.ts" apps/web/src/lib/posts/errors.ts
git commit -m "feat(web): consultas y acciones de la planeación"
```

---

### Task 4: Página "Equipo"

**Files:**
- Create: `apps/web/src/app/(app)/equipo/page.tsx`, `actions.ts`, `team-forms.tsx`
- Modify: `apps/web/src/app/(app)/sidebar.tsx` (item "Equipo" en `NAV`)

- [ ] **Step 1: Implementación**

`apps/web/src/app/(app)/equipo/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { dbErrorMessage } from '@/lib/posts/errors'
import { createClient } from '@/lib/supabase/server'

export interface TeamFormState { error?: string; saved?: boolean }

export async function addTeamMember(_prev: TeamFormState, formData: FormData): Promise<TeamFormState> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('add_team_member', {
    p_email: String(formData.get('email') ?? ''),
    p_name: String(formData.get('name') ?? ''),
  })
  if (error) return { error: dbErrorMessage(error) }
  revalidatePath('/equipo')
  return { saved: true }
}

export async function removeTeamMember(email: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('remove_team_member', { p_email: email })
  if (error) return { error: dbErrorMessage(error) }
  revalidatePath('/equipo')
  return {}
}
```

`apps/web/src/app/(app)/equipo/team-forms.tsx`:

```tsx
'use client'

import { useActionState, useState, useTransition } from 'react'
import { UserMinus } from 'lucide-react'
import { Badge, Button, Field, Input, Notice } from '@/components/ui'
import { addTeamMember, removeTeamMember, type TeamFormState } from './actions'

export function AddMemberForm() {
  const [state, action, pending] = useActionState<TeamFormState, FormData>(addTeamMember, {})
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field label="Nombre">
        <Input name="name" maxLength={60} placeholder="Ana Pérez" />
      </Field>
      <Field label="Correo">
        <Input name="email" type="email" required placeholder="ana@freeleads.io" />
      </Field>
      <Button type="submit" variant="primary" size="lg" disabled={pending}>{pending ? 'Guardando…' : 'Dar acceso'}</Button>
      {state.error && <Notice className="sm:col-span-3">{state.error}</Notice>}
      {state.saved && <Badge tone="success">Guardado. Ya puede entrar con su correo.</Badge>}
    </form>
  )
}

export function RemoveMemberButton({ email, name }: { email: string; name: string }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="flex items-center gap-2">
      {error && <span className="text-meta text-danger-text">{error}</span>}
      <Button
        size="sm"
        variant="danger"
        disabled={pending}
        onClick={() => confirm(`¿Quitar el acceso de ${name}?`) && start(async () => setError((await removeTeamMember(email)).error ?? null))}
      >
        <UserMinus aria-hidden />Quitar
      </Button>
    </span>
  )
}
```

`apps/web/src/app/(app)/equipo/page.tsx`:

```tsx
import { Badge, Card, ListRow, PageHeader } from '@/components/ui'
import { loadTeam } from '@/lib/planning/queries'
import { AddMemberForm, RemoveMemberButton } from './team-forms'

export default async function TeamPage() {
  const team = await loadTeam()
  return (
    <div className="space-y-6">
      <PageHeader title="Equipo" subtitle="Quién puede entrar al panel y aparece como responsable." />
      <Card className="max-w-3xl p-4">
        <AddMemberForm />
      </Card>
      <ul className="max-w-3xl space-y-2">
        {team.map((m) => (
          <li key={m.email}>
            <ListRow
              thumb={<span className="text-group text-fg">{m.name.slice(0, 1).toUpperCase()}</span>}
              title={m.name}
              meta={m.email}
              aside={
                <>
                  <Badge tone={m.joined ? 'success' : 'neutral'}>{m.joined ? 'Activo' : 'Sin entrar todavía'}</Badge>
                  <RemoveMemberButton email={m.email} name={m.name} />
                </>
              }
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
```

En `apps/web/src/app/(app)/sidebar.tsx`, agrega `UsersRound` al import de `lucide-react` y un cuarto elemento a `NAV`:

```tsx
  { href: '/equipo', label: 'Equipo', icon: UsersRound },
```

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: limpio. En el navegador, http://localhost:3000/equipo muestra `equipo@example.com` como "Activo" y el formulario.

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/equipo" "apps/web/src/app/(app)/sidebar.tsx"
git commit -m "feat(web): página de equipo para dar y quitar acceso"
```

---

### Task 5: Piezas de los formularios de planeación

**Files:**
- Modify: `apps/web/src/components/ui/modal.tsx` (tamaño `md`)
- Create: `apps/web/src/app/(app)/planning/form-parts.tsx`

- [ ] **Step 1: Implementación**

En `apps/web/src/components/ui/modal.tsx`, el mapa de tamaños pasa a:

```tsx
const SIZE = { lg: 'md:max-w-6xl', md: 'md:max-w-3xl', sm: 'md:max-w-md' } as const
```

`apps/web/src/app/(app)/planning/form-parts.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { Check, Plus, Trash2, X } from 'lucide-react'
import { Button, Input, Notice, Select } from '@/components/ui'
import { PLANNING_COLORS } from '@/lib/planning/constants'
import type { ChecklistDraft } from '@/lib/planning/form-values'
import type { TeamMember } from '@/lib/planning/queries'
import { cn } from '@/lib/ui/cn'

/** Grupo con etiqueta para controles que no son un solo campo (botones, chips). */
export function FieldGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5" role="group" aria-label={label}>
      <span className="eyebrow block">{label}</span>
      {children}
    </div>
  )
}

export function Seg<T extends string>({ options, labels, value, onChange, label }: {
  options: readonly T[]
  labels: Record<T, string>
  value: T
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div className="inline-flex flex-wrap rounded-ctrl border border-line bg-bg p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          onClick={() => onChange(o)}
          className={cn('rounded-[6px] px-3 py-1 text-control', value === o ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg')}
        >
          {labels[o]}
        </button>
      ))}
    </div>
  )
}

export function TabBar<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (tab: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line px-4" role="tablist">
      {tabs.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-control', value === id ? 'border-pink text-fg' : 'border-transparent text-fg-2 hover:text-fg')}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-pressed={!value}
        onClick={() => onChange('')}
        className={cn('rounded-full border px-3 py-1 text-control', !value ? 'border-pink text-fg' : 'border-line text-fg-2 hover:text-fg')}
      >
        Auto
      </button>
      {PLANNING_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Color ${c}`}
          aria-pressed={value === c}
          onClick={() => onChange(c)}
          className={cn('grid size-7 place-items-center rounded-full', value === c && 'ring-2 ring-fg ring-offset-2 ring-offset-surface')}
          style={{ backgroundColor: c }}
        >
          {value === c && <Check className="size-3.5 text-white drop-shadow" aria-hidden />}
        </button>
      ))}
    </div>
  )
}

export function AssigneePicker({ team, value, onChange }: { team: TeamMember[]; value: string[]; onChange: (emails: string[]) => void }) {
  if (!team.length) return <p className="text-meta text-muted">Agrega personas en Equipo.</p>
  return (
    <div className="flex flex-wrap gap-2">
      {team.map((m) => {
        const on = value.includes(m.email)
        return (
          <button
            key={m.email}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((e) => e !== m.email) : [...value, m.email])}
            className={cn('inline-flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-control', on ? 'border-pink bg-primary-soft text-primary-text' : 'border-line text-fg-2 hover:text-fg')}
          >
            <span className="grid size-6 place-items-center rounded-full bg-line text-badge text-fg">{m.name.slice(0, 1).toUpperCase()}</span>
            {m.name}
          </button>
        )
      })}
    </div>
  )
}

export function ChecklistEditor({ items, onChange, team }: { items: ChecklistDraft[]; onChange: (items: ChecklistDraft[]) => void; team: TeamMember[] }) {
  const [text, setText] = useState('')
  const add = () => {
    const t = text.trim()
    if (!t) return
    onChange([...items, { key: crypto.randomUUID(), text: t, done: false, assignee: null }])
    setText('')
  }
  const update = (key: string, patch: Partial<ChecklistDraft>) => onChange(items.map((i) => (i.key === key ? { ...i, ...patch } : i)))
  return (
    <div className="space-y-3">
      <p className="text-meta text-muted">{items.filter((i) => i.done).length} de {items.length} hechos</p>
      <ul className="space-y-1.5">
        {items.map((i) => (
          <li key={i.key} className="flex items-center gap-2 rounded-ctrl border border-line bg-bg px-2 py-1.5">
            <input type="checkbox" className="size-4 shrink-0 accent-pink" checked={i.done} onChange={(e) => update(i.key, { done: e.target.checked })} aria-label={`Hecho: ${i.text}`} />
            <input
              value={i.text}
              onChange={(e) => update(i.key, { text: e.target.value })}
              aria-label="Pendiente"
              className={cn('min-w-0 flex-1 bg-transparent text-body outline-none', i.done ? 'text-muted line-through' : 'text-fg')}
            />
            <Select inline value={i.assignee ?? ''} onChange={(e) => update(i.key, { assignee: e.target.value || null })} aria-label="Responsable">
              <option value="">Sin responsable</option>
              {team.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
            </Select>
            <button type="button" aria-label="Quitar pendiente" onClick={() => onChange(items.filter((x) => x.key !== i.key))} className="grid size-7 shrink-0 place-items-center rounded-badge text-danger-text hover:bg-danger-soft">
              <X className="size-3.5" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          placeholder="Escribe un pendiente y presiona Enter"
          aria-label="Nuevo pendiente"
        />
        <Button onClick={add} size="lg"><Plus aria-hidden />Agregar</Button>
      </div>
    </div>
  )
}

/** Pie común: borrar (si existe), cancelar y guardar. */
export function FormFooter({ error, pending, onCancel, onSave, onDelete }: {
  error: string | null
  pending: boolean
  onCancel: () => void
  onSave: () => void
  onDelete?: () => void
}) {
  return (
    <footer className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
      {onDelete && <Button variant="danger" disabled={pending} onClick={onDelete}><Trash2 aria-hidden />Borrar</Button>}
      <div className="ml-auto flex items-center gap-2">
        <Button variant="ghost" onClick={onCancel}>Cancelar</Button>
        <Button variant="primary" disabled={pending} onClick={onSave}>{pending ? 'Guardando…' : 'Guardar'}</Button>
      </div>
      {error && <Notice className="w-full">{error}</Notice>}
    </footer>
  )
}

/** Pendientes del formulario → lo que espera la acción (sin vacíos). */
export function checklistPayload(items: ChecklistDraft[]) {
  return items.filter((i) => i.text.trim()).map(({ text, done, assignee }) => ({ text, done, assignee: assignee ?? '' }))
}
```

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: limpio.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/components/ui/modal.tsx "apps/web/src/app/(app)/planning/form-parts.tsx"
git commit -m "feat(web): piezas de formulario de la planeación (pestañas, colores, responsables, pendientes)"
```

---

### Task 6: Ventana de actividad

**Files:**
- Create: `apps/web/src/app/(app)/planning/activity-modal.tsx`

- [ ] **Step 1: Implementación**

```tsx
'use client'

import { useCallback, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckSquare, Users, Video } from 'lucide-react'
import { Button, Field, Input, Select, Textarea } from '@/components/ui'
import { Modal } from '@/components/ui/modal'
import { ACTIVITY_KIND_LABEL, ACTIVITY_KINDS, RECURRENCE_LABEL, RECURRENCES, type ActivityKind } from '@/lib/planning/constants'
import type { ActivityForm } from '@/lib/planning/form-values'
import type { CampaignOption, TeamMember } from '@/lib/planning/queries'
import { addMinutesToTime } from '@/lib/planning/times'
import { deleteActivity, saveActivity } from './actions'
import { AssigneePicker, checklistPayload, ChecklistEditor, ColorPicker, FieldGroup, FormFooter, Seg, TabBar } from './form-parts'

export const KIND_ICON: Record<ActivityKind, typeof Users> = { junta: Users, grabacion: Video, tarea: CheckSquare }
type Tab = 'detalles' | 'notas' | 'pendientes'

export function ActivityModal({ closeHref, initial, brands, campaigns, team }: {
  closeHref: string
  initial: ActivityForm
  brands: { id: string; name: string }[]
  campaigns: CampaignOption[]
  team: TeamMember[]
}) {
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [tab, setTab] = useState<Tab>('detalles')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = <K extends keyof ActivityForm>(key: K, value: ActivityForm[K]) => setV((prev) => ({ ...prev, [key]: value }))
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  const finish = () => {
    router.push(closeHref, { scroll: false })
    router.refresh()
  }
  const Icon = KIND_ICON[v.kind]
  const doneCount = v.checklist.filter((i) => i.done).length

  function save() {
    setError(null)
    start(async () => {
      const r = await saveActivity({ ...v, checklist: checklistPayload(v.checklist) })
      if (r.ok) finish()
      else setError(r.error)
    })
  }
  function remove() {
    if (!v.id || !confirm(v.recurrence === 'none' ? '¿Borrar esta actividad?' : '¿Borrar esta actividad? Se borra toda la serie.')) return
    start(async () => {
      const r = await deleteActivity(v.id)
      if (r.ok) finish()
      else setError(r.error)
    })
  }

  return (
    <Modal
      size="md"
      title={v.id ? 'Editar actividad' : 'Nueva actividad'}
      onClose={close}
      header={
        <>
          <Icon className="size-4 text-info-text" aria-hidden />
          <h2 className="truncate text-section text-fg">{v.id ? v.title || 'Actividad' : 'Nueva actividad'}</h2>
        </>
      }
    >
      <TabBar<Tab> tabs={[['detalles', 'Detalles'], ['notas', 'Notas'], ['pendientes', `Pendientes · ${doneCount} de ${v.checklist.length}`]]} value={tab} onChange={setTab} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {tab === 'detalles' && (
          <>
            <Field label="Título">
              <Input value={v.title} onChange={(e) => set('title', e.target.value)} placeholder="Ej. Grabación con cliente" autoFocus maxLength={120} />
            </Field>
            <FieldGroup label="Tipo">
              <Seg label="Tipo" options={ACTIVITY_KINDS} labels={ACTIVITY_KIND_LABEL} value={v.kind} onChange={(k) => set('kind', k)} />
            </FieldGroup>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Fecha">
                <Input type="date" value={v.date} onChange={(e) => set('date', e.target.value)} />
              </Field>
              {!v.allDay && (
                <>
                  <Field label="Inicio">
                    <Input type="time" value={v.startTime} onChange={(e) => set('startTime', e.target.value)} />
                  </Field>
                  <Field label="Fin">
                    <Input type="time" value={v.endTime} onChange={(e) => set('endTime', e.target.value)} />
                  </Field>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!v.allDay && [30, 60, 120].map((m) => (
                <Button key={m} size="sm" variant="ghost" onClick={() => set('endTime', addMinutesToTime(v.startTime, m))}>
                  {m < 60 ? `${m} min` : `${m / 60} h`}
                </Button>
              ))}
              <label className="ml-auto flex items-center gap-2 text-body text-fg-2">
                <input type="checkbox" className="size-4 accent-pink" checked={v.allDay} onChange={(e) => set('allDay', e.target.checked)} />
                Todo el día
              </label>
            </div>
            <FieldGroup label="Repetir">
              <Seg label="Repetir" options={RECURRENCES} labels={RECURRENCE_LABEL} value={v.recurrence} onChange={(r) => set('recurrence', r)} />
            </FieldGroup>
            {v.recurrence !== 'none' && (
              <Field label="Hasta (opcional)" hint="Sin fecha, se repite indefinidamente.">
                <Input type="date" value={v.recurrenceUntil} min={v.date} onChange={(e) => set('recurrenceUntil', e.target.value)} />
              </Field>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Marca (opcional)">
                <Select value={v.brandId} onChange={(e) => setV((prev) => ({ ...prev, brandId: e.target.value, campaignId: '' }))}>
                  <option value="">Ninguna — actividad general</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
              <Field label="Campaña (opcional)">
                <Select value={v.campaignId} disabled={!v.brandId} onChange={(e) => set('campaignId', e.target.value)}>
                  <option value="">{v.brandId ? 'Sin campaña' : 'Elige primero una marca'}</option>
                  {campaigns.filter((c) => c.brand_id === v.brandId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Lugar o link (opcional)">
              <Input value={v.location} onChange={(e) => set('location', e.target.value)} placeholder="Oficina, Meet, dirección…" maxLength={500} />
            </Field>
            <FieldGroup label="Color">
              <ColorPicker value={v.color} onChange={(c) => set('color', c)} />
            </FieldGroup>
            <FieldGroup label="Responsables">
              <AssigneePicker team={team} value={v.assignees} onChange={(a) => set('assignees', a)} />
            </FieldGroup>
          </>
        )}
        {tab === 'notas' && <Textarea rows={14} value={v.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Agenda, acuerdos, ideas…" aria-label="Notas" />}
        {tab === 'pendientes' && <ChecklistEditor items={v.checklist} onChange={(c) => set('checklist', c)} team={team} />}
      </div>
      <FormFooter error={error} pending={pending} onCancel={close} onSave={save} onDelete={v.id ? remove : undefined} />
    </Modal>
  )
}
```

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: limpio.

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/planning/activity-modal.tsx"
git commit -m "feat(web): ventana de actividad con detalles, notas y pendientes"
```

---

### Task 7: Ventanas de campaña y de anuncio

**Files:**
- Create: `apps/web/src/app/(app)/planning/campaign-modal.tsx`, `apps/web/src/app/(app)/planning/ad-modal.tsx`

- [ ] **Step 1: Implementación**

`apps/web/src/app/(app)/planning/campaign-modal.tsx`:

```tsx
'use client'

import { useCallback, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Flag, Megaphone } from 'lucide-react'
import { Field, Input, Select, Textarea } from '@/components/ui'
import { Modal } from '@/components/ui/modal'
import { CAMPAIGN_STATUS_LABEL, CAMPAIGN_STATUSES, mxn } from '@/lib/planning/constants'
import type { CampaignForm } from '@/lib/planning/form-values'
import type { CampaignContents, TeamMember } from '@/lib/planning/queries'
import { deleteCampaign, saveCampaign } from './actions'
import { checklistPayload, ChecklistEditor, ColorPicker, FieldGroup, FormFooter, Seg, TabBar } from './form-parts'
import { KIND_ICON } from './activity-modal'

type Tab = 'detalles' | 'contenido' | 'notas' | 'pendientes'
const date = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })

export function CampaignModal({ closeHref, initial, brands, team, contents }: {
  closeHref: string
  initial: CampaignForm
  brands: { id: string; name: string }[]
  team: TeamMember[]
  contents: CampaignContents | null
}) {
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [tab, setTab] = useState<Tab>('detalles')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = <K extends keyof CampaignForm>(key: K, value: CampaignForm[K]) => setV((prev) => ({ ...prev, [key]: value }))
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  const finish = () => {
    router.push(closeHref, { scroll: false })
    router.refresh()
  }

  function save() {
    setError(null)
    start(async () => {
      const r = await saveCampaign({ ...v, checklist: checklistPayload(v.checklist) })
      if (r.ok) finish()
      else setError(r.error)
    })
  }
  function remove() {
    if (!v.id || !confirm('¿Borrar esta campaña? Sus publicaciones, actividades y anuncios se quedan, pero sin campaña.')) return
    start(async () => {
      const r = await deleteCampaign(v.id)
      if (r.ok) finish()
      else setError(r.error)
    })
  }

  const tabs: [Tab, string][] = [['detalles', 'Detalles'], ...(contents ? [['contenido', 'Contenido'] as [Tab, string]] : []), ['notas', 'Notas'], ['pendientes', `Pendientes · ${v.checklist.filter((i) => i.done).length} de ${v.checklist.length}`]]

  return (
    <Modal
      size="md"
      title={v.id ? 'Editar campaña' : 'Nueva campaña'}
      onClose={close}
      header={
        <>
          <Flag className="size-4 text-primary-text" aria-hidden />
          <h2 className="truncate text-section text-fg">{v.id ? v.name || 'Campaña' : 'Nueva campaña'}</h2>
        </>
      }
    >
      <TabBar<Tab> tabs={tabs} value={tab} onChange={setTab} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {tab === 'detalles' && (
          <>
            <Field label="Nombre">
              <Input value={v.name} onChange={(e) => set('name', e.target.value)} placeholder="Ej. Buen Fin Freeleads" autoFocus maxLength={80} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Marca">
                <Select value={v.brandId} onChange={(e) => set('brandId', e.target.value)}>
                  <option value="">Elige una marca</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
              <Field label="Inicio">
                <Input type="date" value={v.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
              </Field>
              <Field label="Fin">
                <Input type="date" value={v.endsOn} min={v.startsOn} onChange={(e) => set('endsOn', e.target.value)} />
              </Field>
            </div>
            <Field label="Objetivo">
              <Textarea rows={3} value={v.objective} onChange={(e) => set('objective', e.target.value)} placeholder="¿Qué quieres lograr? Ej. 40 citas agendadas" maxLength={500} />
            </Field>
            <Field label="Presupuesto (MXN, opcional)">
              <Input inputMode="decimal" value={v.budget} onChange={(e) => set('budget', e.target.value)} placeholder="5000" />
            </Field>
            <FieldGroup label="Estado">
              <Seg label="Estado" options={CAMPAIGN_STATUSES} labels={CAMPAIGN_STATUS_LABEL} value={v.status} onChange={(s) => set('status', s)} />
            </FieldGroup>
            <FieldGroup label="Color">
              <ColorPicker value={v.color} onChange={(c) => set('color', c)} />
            </FieldGroup>
          </>
        )}
        {tab === 'contenido' && contents && (
          <div className="space-y-4">
            <section className="space-y-1.5">
              <h3 className="eyebrow">Publicaciones · {contents.posts.length}</h3>
              {contents.posts.map((p) => (
                <Link key={p.id} href={`/posts/${p.id}`} className="block truncate rounded-ctrl border border-line bg-bg px-3 py-2 text-body text-fg hover:border-line-strong">
                  <span className="font-mono text-meta text-muted">{p.scheduledAt ? date(p.scheduledAt) : 'Sin fecha'}</span> {p.caption || 'Sin texto'}
                </Link>
              ))}
            </section>
            <section className="space-y-1.5">
              <h3 className="eyebrow">Actividades · {contents.activities.length}</h3>
              {contents.activities.map((a) => {
                const Icon = KIND_ICON.junta
                return (
                  <Link key={a.id} href={`${closeHref}&actividad=${a.id}`} scroll={false} className="flex items-center gap-2 rounded-ctrl border border-line bg-bg px-3 py-2 text-body text-fg hover:border-line-strong">
                    <Icon className="size-3.5 text-muted" aria-hidden /><span className="font-mono text-meta text-muted">{date(a.startsAt)}</span> {a.title}
                  </Link>
                )
              })}
            </section>
            <section className="space-y-1.5">
              <h3 className="eyebrow">Anuncios · {contents.ads.length}</h3>
              {contents.ads.map((a) => (
                <Link key={a.id} href={`${closeHref}&anuncio=${a.id}`} scroll={false} className="flex items-center gap-2 rounded-ctrl border border-line bg-bg px-3 py-2 text-body text-fg hover:border-line-strong">
                  <Megaphone className="size-3.5 text-muted" aria-hidden />{a.name}
                  <span className="ml-auto font-mono text-meta text-muted">{mxn(a.budgetMxn)}{a.budgetType === 'daily' ? '/día' : ''}</span>
                </Link>
              ))}
            </section>
          </div>
        )}
        {tab === 'notas' && <Textarea rows={14} value={v.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Idea central, mensajes, ofertas…" aria-label="Notas" />}
        {tab === 'pendientes' && <ChecklistEditor items={v.checklist} onChange={(c) => set('checklist', c)} team={team} />}
      </div>
      <FormFooter error={error} pending={pending} onCancel={close} onSave={save} onDelete={v.id ? remove : undefined} />
    </Modal>
  )
}
```

`apps/web/src/app/(app)/planning/ad-modal.tsx`:

```tsx
'use client'

import { useCallback, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink, Megaphone } from 'lucide-react'
import { Field, Input, Select, Textarea } from '@/components/ui'
import { Modal } from '@/components/ui/modal'
import { AD_BUDGET_LABEL, AD_OBJECTIVE_LABEL, AD_OBJECTIVES, AD_STATUS_LABEL, AD_STATUSES, type AdBudgetType } from '@/lib/planning/constants'
import type { AdForm } from '@/lib/planning/form-values'
import type { CampaignOption, TeamMember } from '@/lib/planning/queries'
import { deleteAd, saveAd } from './actions'
import { checklistPayload, ChecklistEditor, FieldGroup, FormFooter, Seg, TabBar } from './form-parts'

type Tab = 'detalles' | 'notas' | 'pendientes'
const BUDGET_TYPES: AdBudgetType[] = ['daily', 'total']

export function AdModal({ closeHref, initial, brands, campaigns, team }: {
  closeHref: string
  initial: AdForm
  brands: { id: string; name: string }[]
  campaigns: CampaignOption[]
  team: TeamMember[]
}) {
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [tab, setTab] = useState<Tab>('detalles')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = <K extends keyof AdForm>(key: K, value: AdForm[K]) => setV((prev) => ({ ...prev, [key]: value }))
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  const finish = () => {
    router.push(closeHref, { scroll: false })
    router.refresh()
  }

  function save() {
    setError(null)
    start(async () => {
      const r = await saveAd({ ...v, checklist: checklistPayload(v.checklist) })
      if (r.ok) finish()
      else setError(r.error)
    })
  }
  function remove() {
    if (!v.id || !confirm('¿Borrar este anuncio planeado? No se toca nada en Meta.')) return
    start(async () => {
      const r = await deleteAd(v.id)
      if (r.ok) finish()
      else setError(r.error)
    })
  }

  return (
    <Modal
      size="md"
      title={v.id ? 'Editar anuncio' : 'Nuevo anuncio'}
      onClose={close}
      header={
        <>
          <Megaphone className="size-4 text-active-text" aria-hidden />
          <h2 className="truncate text-section text-fg">{v.id ? v.name || 'Anuncio' : 'Nuevo anuncio'}</h2>
        </>
      }
    >
      <TabBar<Tab> tabs={[['detalles', 'Detalles'], ['notas', 'Notas'], ['pendientes', `Pendientes · ${v.checklist.filter((i) => i.done).length} de ${v.checklist.length}`]]} value={tab} onChange={setTab} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {tab === 'detalles' && (
          <>
            <Field label="Nombre">
              <Input value={v.name} onChange={(e) => set('name', e.target.value)} placeholder="Ej. Leads Buen Fin — video Eiryn" autoFocus maxLength={120} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Marca">
                <Select value={v.brandId} onChange={(e) => setV((prev) => ({ ...prev, brandId: e.target.value, campaignId: '' }))}>
                  <option value="">Elige una marca</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
              <Field label="Campaña (opcional)">
                <Select value={v.campaignId} disabled={!v.brandId} onChange={(e) => set('campaignId', e.target.value)}>
                  <option value="">{v.brandId ? 'Sin campaña' : 'Elige primero una marca'}</option>
                  {campaigns.filter((c) => c.brand_id === v.brandId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Objetivo en Meta">
              <Select value={v.objective} onChange={(e) => set('objective', e.target.value as AdForm['objective'])}>
                {AD_OBJECTIVES.map((o) => <option key={o} value={o}>{AD_OBJECTIVE_LABEL[o]}</option>)}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
              <FieldGroup label="Presupuesto">
                <Seg label="Tipo de presupuesto" options={BUDGET_TYPES} labels={AD_BUDGET_LABEL} value={v.budgetType} onChange={(t) => set('budgetType', t)} />
              </FieldGroup>
              <Field label={v.budgetType === 'daily' ? 'MXN por día' : 'MXN en total'}>
                <Input inputMode="decimal" value={v.budget} onChange={(e) => set('budget', e.target.value)} placeholder="300" />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Inicio">
                <Input type="date" value={v.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
              </Field>
              <Field label="Fin (opcional)">
                <Input type="date" value={v.endsOn} min={v.startsOn} onChange={(e) => set('endsOn', e.target.value)} />
              </Field>
            </div>
            <FieldGroup label="Estado">
              <Seg label="Estado" options={AD_STATUSES} labels={AD_STATUS_LABEL} value={v.status} onChange={(s) => set('status', s)} />
            </FieldGroup>
            <Field label="Enlace al Administrador de anuncios (opcional)" hint={v.adsManagerUrl.startsWith('https://') ? <a href={v.adsManagerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-info-text hover:underline">Abrir en Meta<ExternalLink className="size-3" aria-hidden /></a> : undefined}>
              <Input value={v.adsManagerUrl} onChange={(e) => set('adsManagerUrl', e.target.value)} placeholder="https://adsmanager.facebook.com/…" />
            </Field>
          </>
        )}
        {tab === 'notas' && <Textarea rows={14} value={v.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Público, creativos, copys, pruebas A/B…" aria-label="Notas" />}
        {tab === 'pendientes' && <ChecklistEditor items={v.checklist} onChange={(c) => set('checklist', c)} team={team} />}
      </div>
      <FormFooter error={error} pending={pending} onCancel={close} onSave={save} onDelete={v.id ? remove : undefined} />
    </Modal>
  )
}
```

Nota sobre el `hint` del enlace: `Field` es un `<label>`; un `<a>` dentro de un label es válido y funciona. Si lint lo marca, muévelo debajo del `Field` como `<p>`.

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: limpio.

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/planning/campaign-modal.tsx" "apps/web/src/app/(app)/planning/ad-modal.tsx"
git commit -m "feat(web): ventanas de campaña y de anuncio planeado"
```

---

### Task 8: El calendario muestra y abre la planeación

**Files:**
- Create: `apps/web/src/app/(app)/calendar/day-planning.tsx`, `apps/web/src/app/(app)/calendar/create-chooser-modal.tsx`
- Modify: `apps/web/src/app/(app)/calendar/page.tsx`, `apps/web/src/app/(app)/calendar/calendar-grid.tsx`

- [ ] **Step 1: Chips del día y selector "crear"**

`apps/web/src/app/(app)/calendar/day-planning.tsx`:

```tsx
import Link from 'next/link'
import { Megaphone } from 'lucide-react'
import { mxn } from '@/lib/planning/constants'
import type { PlanningCalendar } from '@/lib/planning/queries'
import { dayKeyInTz, timeInTz } from '@/lib/time'
import { cn } from '@/lib/ui/cn'
import { KIND_ICON } from '../planning/activity-modal'

/** Campañas (barra), actividades y anuncios de un día de la cuadrícula. */
export function DayPlanning({ day, rowStart, planning, baseHref }: { day: string; rowStart: boolean; planning: PlanningCalendar; baseHref: string }) {
  const bars = planning.campaigns.filter((c) => c.startsOn <= day && day <= c.endsOn)
  const activities = planning.activities
    .filter((a) => dayKeyInTz(a.startsAt, a.tz) === day)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startsAt.localeCompare(b.startsAt))
  const ads = planning.ads.filter((a) => a.startsOn === day)
  if (!bars.length && !activities.length && !ads.length) return null

  return (
    <>
      {bars.map((c) => (
        <Link
          key={c.id}
          href={`${baseHref}&campana=${c.id}`}
          scroll={false}
          title={c.name}
          className={cn(
            'block truncate py-0.5 text-badge text-fg',
            c.startsOn === day ? 'ml-0 rounded-l-badge pl-1.5' : '-ml-1.5 pl-3',
            c.endsOn === day ? 'mr-0 rounded-r-badge' : '-mr-1.5',
          )}
          style={{ backgroundColor: `${c.color}2E`, boxShadow: c.startsOn === day ? `inset 3px 0 0 ${c.color}` : undefined }}
        >
          {c.startsOn === day || rowStart ? c.name : ' '}
        </Link>
      ))}
      {activities.map((a) => {
        const Icon = KIND_ICON[a.kind]
        return (
          <Link
            key={`${a.id}-${a.startsAt}`}
            href={`${baseHref}&actividad=${a.id}`}
            scroll={false}
            title={a.title}
            className="flex items-center gap-1 rounded-ctrl border border-line bg-bg px-1.5 py-1 text-meta text-fg-2 hover:border-line-strong"
          >
            <Icon className="size-3 shrink-0" style={{ color: a.color }} aria-hidden />
            {!a.allDay && <span className="font-mono text-fg">{timeInTz(a.startsAt, a.tz)}</span>}
            <span className="truncate">{a.title}</span>
          </Link>
        )
      })}
      {ads.map((a) => (
        <Link
          key={a.id}
          href={`${baseHref}&anuncio=${a.id}`}
          scroll={false}
          title={a.name}
          className="flex items-center gap-1 rounded-ctrl border border-line bg-bg px-1.5 py-1 text-meta text-fg-2 hover:border-line-strong"
        >
          <Megaphone className="size-3 shrink-0 text-active-text" aria-hidden />
          <span className="truncate">{a.name}</span>
          <span className="ml-auto shrink-0 font-mono text-fg">{mxn(a.budgetMxn)}{a.budgetType === 'daily' ? '/d' : ''}</span>
        </Link>
      ))}
    </>
  )
}
```

`apps/web/src/app/(app)/calendar/create-chooser-modal.tsx`:

```tsx
'use client'

import { useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CalendarClock, Flag, Megaphone, Send } from 'lucide-react'
import { Modal } from '@/components/ui/modal'

export function CreateChooserModal({ closeHref, hrefs }: { closeHref: string; hrefs: { post: string; activity: string; campaign: string; ad: string } }) {
  const router = useRouter()
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  const options = [
    { href: hrefs.post, icon: Send, label: 'Publicación', hint: 'Post, carrusel, story o reel' },
    { href: hrefs.activity, icon: CalendarClock, label: 'Actividad', hint: 'Junta, grabación o tarea' },
    { href: hrefs.campaign, icon: Flag, label: 'Campaña', hint: 'Periodo con objetivo y presupuesto' },
    { href: hrefs.ad, icon: Megaphone, label: 'Anuncio', hint: 'Publicidad planeada en Meta' },
  ]
  return (
    <Modal title="¿Qué quieres crear?" size="sm" onClose={close}>
      <ul className="space-y-1 p-3">
        {options.map((o) => (
          <li key={o.label}>
            <Link href={o.href} scroll={false} className="flex items-center gap-3 rounded-ctrl px-3 py-2.5 hover:bg-line/40">
              <span className="grid size-9 place-items-center rounded-ctrl bg-primary-soft text-primary-text"><o.icon className="size-4" aria-hidden /></span>
              <span>
                <span className="block text-group text-fg">{o.label}</span>
                <span className="block text-meta text-muted">{o.hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
```

- [ ] **Step 2: Cuadrícula**

En `apps/web/src/app/(app)/calendar/calendar-grid.tsx`:

1. Imports nuevos:

```tsx
import type { PlanningCalendar } from '@/lib/planning/queries'
import { DayPlanning } from './day-planning'
```

2. Props: agrega `planning: PlanningCalendar` a la firma y al tipo (después de `newPostBrand`), y quita `newPostBrand` (ya no se usa: el "+" abre el selector).

3. `days.map((day) => {` pasa a `days.map((day, index) => {`.

4. El `href` del enlace "+" del día pasa a `` `${baseHref}&crear=1&fecha=${day}` `` y su `title`/`aria-label` a `"Crear en este día"`.

5. Justo después del `<div className="flex h-6 …">…</div>` de cada día y **antes** de `{(byDay.get(day) ?? []).map(…)}`, agrega:

```tsx
                  <DayPlanning day={day} rowStart={index % 7 === 0} planning={planning} baseHref={baseHref} />
```

Todo lo demás (arrastrar, `MOVABLE`, `reschedulePost`, enlaces de publicaciones) queda igual.

- [ ] **Step 3: Página**

En `apps/web/src/app/(app)/calendar/page.tsx`:

1. Imports nuevos (únelos con los existentes):

```tsx
import { CalendarClock, Flag, Megaphone, Send } from 'lucide-react'
import { LAYER_LABEL, LAYERS, parseLayers, toggleLayer, type Layer } from '@/lib/planning/constants'
import { activityToForm, adToForm, campaignToForm, newActivityForm, newAdForm, newCampaignForm } from '@/lib/planning/form-values'
import { loadActivity, loadAd, loadCampaign, loadCampaignOptions, loadPlanning, loadTeam } from '@/lib/planning/queries'
import { TEAM_TZ } from '@/lib/time'
import { ActivityModal } from '../planning/activity-modal'
import { AdModal } from '../planning/ad-modal'
import { CampaignModal } from '../planning/campaign-modal'
import { CreateChooserModal } from './create-chooser-modal'
```

2. `searchParams` gana `capas?: string; crear?: string; actividad?: string; campana?: string; anuncio?: string`, y se desestructuran.

3. Reemplaza `const tz = brand?.timezone ?? 'America/Mexico_City'` por `const tz = brand?.timezone ?? TEAM_TZ`.

4. Antes de `href`, agrega `const layers = parseLayers(capas)` y en `href` agrega `capas` a los parámetros base: `Object.entries({ vista: view, dia: anchor, marca: brandId, capas, ...params })` (así la URL conserva las capas; `capas` indefinido se omite).

5. Reemplaza `const items = await loadCalendar(fromIso, toIso, brandId)` por:

```tsx
  const [items, planning] = await Promise.all([
    layers.includes('pub') ? loadCalendar(fromIso, toIso, brandId) : Promise.resolve([]),
    loadPlanning({
      fromIso, toIso, fromDay: days[0], toDay: days[days.length - 1], brandId,
      include: { activities: layers.includes('act'), campaigns: layers.includes('camp'), ads: layers.includes('ads') },
    }),
  ])
```

6. Después del bloque que arma `modal` para `editar`/`nueva` (deja ese bloque igual), agrega:

```tsx
  const brandOptions = brands.map((b) => ({ id: b.id, name: b.name }))
  const defaultDay = newDay ?? today
  if (!modal && crear) {
    modal = (
      <CreateChooserModal
        closeHref={closeHref}
        hrefs={{
          post: withModal(newDay ? { nueva: brandId ?? 'elegir', fecha: newDay } : { nueva: brandId ?? 'elegir' }),
          activity: withModal(newDay ? { actividad: 'nueva', fecha: newDay } : { actividad: 'nueva' }),
          campaign: withModal(newDay ? { campana: 'nueva', fecha: newDay } : { campana: 'nueva' }),
          ad: withModal(newDay ? { anuncio: 'nueva', fecha: newDay } : { anuncio: 'nueva' }),
        }}
      />
    )
  } else if (!modal && (actividad || campana || anuncio)) {
    const [team, campaignOptions] = await Promise.all([loadTeam(), loadCampaignOptions()])
    if (actividad) {
      const found = actividad === 'nueva' ? null : await loadActivity(actividad)
      if (actividad === 'nueva' || found) {
        modal = (
          <ActivityModal
            closeHref={closeHref}
            brands={brandOptions}
            campaigns={campaignOptions}
            team={team}
            initial={found ? activityToForm(found.activity, found.checklist, found.tz) : newActivityForm(defaultDay, brandId ?? '')}
          />
        )
      }
    } else if (campana) {
      const found = campana === 'nueva' ? null : await loadCampaign(campana)
      if (campana === 'nueva' || found) {
        modal = (
          <CampaignModal
            closeHref={closeHref}
            brands={brandOptions}
            team={team}
            contents={found?.contents ?? null}
            initial={found ? campaignToForm(found.campaign, found.checklist) : newCampaignForm(defaultDay, brandId ?? '')}
          />
        )
      }
    } else if (anuncio) {
      const found = anuncio === 'nueva' ? null : await loadAd(anuncio)
      if (anuncio === 'nueva' || found) {
        modal = (
          <AdModal
            closeHref={closeHref}
            brands={brandOptions}
            campaigns={campaignOptions}
            team={team}
            initial={found ? adToForm(found.ad, found.checklist) : newAdForm(defaultDay, brandId ?? '')}
          />
        )
      }
    }
  }
```

(`newDay`, `withModal`, `closeHref` y `modal` ya existen; `modal` debe declararse con `let`.)

7. El botón "Nuevo post" de la cabecera pasa a:

```tsx
            <ButtonLink href={withModal({ crear: '1' })} scroll={false} variant="primary"><Plus aria-hidden />Nuevo</ButtonLink>
```

8. Debajo de la fila de marcas para celular (`<nav aria-label="Marca" …>`), agrega la fila de capas:

```tsx
      <nav aria-label="Capas" className="flex flex-wrap gap-1.5">
        {LAYERS.map((layer: Layer) => {
          const Icon = { pub: Send, act: CalendarClock, camp: Flag, ads: Megaphone }[layer]
          const on = layers.includes(layer)
          return (
            <ButtonLink key={layer} href={href({ capas: toggleLayer(layers, layer) })} size="sm" variant={on ? 'primary' : 'secondary'} aria-pressed={on}>
              <Icon aria-hidden />{LAYER_LABEL[layer]}
            </ButtonLink>
          )
        })}
      </nav>
```

9. En `<CalendarGrid … />`, quita `newPostBrand={…}` y agrega `planning={planning}`.

10. El subtítulo cuenta publicaciones; déjalo igual (cuenta solo publicaciones visibles).

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: 74 pasan; typecheck limpio; lint sin errores. `grep -rn "newPostBrand" apps/web/src` sin resultados.

- [ ] **Step 5: Commit**

```bash
git add "apps/web/src/app/(app)/calendar"
git commit -m "feat(web): capas de planeación en el calendario y selector para crear"
```

---

### Task 9: Ligar publicaciones a campañas

**Files:**
- Modify: `apps/web/src/lib/posts/queries.ts` (`PostRow.campaign_id`)
- Modify: `apps/web/src/app/(app)/posts/actions.ts` (`SaveInput.campaignId`)
- Modify: `apps/web/src/app/(app)/posts/post-editor.tsx` (campo Campaña)
- Modify: `apps/web/src/app/(app)/calendar/page.tsx`, `apps/web/src/app/(app)/calendar/post-modal.tsx`, `apps/web/src/app/(app)/brands/[id]/posts/new/page.tsx`, `apps/web/src/app/(app)/posts/[postId]/edit/page.tsx`

- [ ] **Step 1: Datos y acción**

En `apps/web/src/lib/posts/queries.ts`:
- `PostRow` gana `campaign_id: string | null`.
- En `loadPost`, el select de `posts` pasa a `'id, brand_id, base_caption, scheduled_at, source, campaign_id'`.

En `apps/web/src/app/(app)/posts/actions.ts`:
- `SaveInput` gana `campaignId: string | null`.
- En `savePost`, justo después de que `save_post_draft` devuelve `postId` sin error (antes del bloque `if (intent === 'schedule')`), agrega:

```ts
  // La campaña no forma parte del contenido: se liga aparte y no afecta lo programado.
  const { error: campaignError } = await supabase.rpc('set_post_campaign', { p_post_id: postId, p_campaign_id: input.campaignId ?? undefined })
  if (campaignError) return { ok: false, error: 'Se guardó, pero no se pudo ligar a la campaña.', postId }
```

- [ ] **Step 2: Editor**

En `apps/web/src/app/(app)/posts/post-editor.tsx`:
- `EditorInitial` gana `campaignId: string | null`.
- Props de `PostEditor` ganan `campaigns?: { id: string; name: string }[]` (las campañas de esta marca).
- Estado nuevo: `const [campaignId, setCampaignId] = useState(initial.campaignId ?? '')`.
- En `submit`, `input` gana `campaignId: campaignId || null`.
- Después de la sección "Tipo", agrega (solo si hay campañas):

```tsx
          {(campaigns?.length ?? 0) > 0 && (
            <section className="space-y-2">
              <h3 className="eyebrow">Campaña (opcional)</h3>
              <Select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} aria-label="Campaña">
                <option value="">Sin campaña</option>
                {campaigns!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </section>
          )}
```

(agrega `Select` al import de `@/components/ui`).

- [ ] **Step 3: Quien abre el editor**

En cada lugar que construye `EditorInitial` agrega `campaignId` y pasa `campaigns`:

- `apps/web/src/app/(app)/calendar/page.tsx`: en el `PostModal` de `editar`, `initial` gana `campaignId: bundle.post.campaign_id`; en el de `nueva`, `campaignId: null`. En ambos casos carga `loadCampaignOptions(<id de la marca>)` y pásalo como `campaigns`.
- `apps/web/src/app/(app)/calendar/post-modal.tsx`: prop nueva `campaigns: { id: string; name: string }[]` que se reenvía a `PostEditor`.
- `apps/web/src/app/(app)/brands/[id]/posts/new/page.tsx`: `initial` gana `campaignId: null`; carga `loadCampaignOptions(id)` y pásalo como `campaigns`.
- `apps/web/src/app/(app)/posts/[postId]/edit/page.tsx`: `initial` gana `campaignId: bundle.post.campaign_id`; carga `loadCampaignOptions(bundle.brand.id)` y pásalo como `campaigns`.

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: 74 pasan; typecheck limpio (si falla en un sitio que construye `EditorInitial` o `SaveInput` y que no se listó aquí, agrégale `campaignId: null`); lint sin errores.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/posts/queries.ts "apps/web/src/app/(app)/posts" "apps/web/src/app/(app)/calendar" "apps/web/src/app/(app)/brands/[id]/posts/new/page.tsx"
git commit -m "feat(web): ligar publicaciones a una campaña desde el editor"
```

---

### Task 10: Prueba en el navegador y revisión

**Files:** solo correcciones puntuales que salgan.

- [ ] **Step 1: Pruebas completas**

Run: `pnpm test && pnpm test:db && pnpm typecheck && pnpm --filter @programador/web lint`
Expected:
- web 74, publishers 164 (+1 skipped), worker 69, storage 8.
- db 78.
- typecheck limpio y lint sin errores.

- [ ] **Step 2: Recorrido**

En http://localhost:3000, con marca **Freepi** (sin cuentas reales), en oscuro y en claro, escritorio y 375px:

1. "Nuevo" → Campaña → "Prueba campaña", Freepi, 7 días desde mañana, presupuesto 5000, color rosa, 2 pendientes → Guardar. La barra aparece en el calendario.
2. "+" de mañana → Actividad → "Junta prueba", Freepi, la campaña de prueba, semanal hasta dentro de 3 semanas, responsable `equipo@example.com`, 1 pendiente → Guardar. Aparece cada semana a su hora.
3. "Nuevo" → Anuncio → "Anuncio prueba", Freepi, campaña de prueba, Clientes potenciales, 300 diario → aparece con "$300/d".
4. Apagar la capa Actividades: desaparecen las actividades y la URL lleva `capas=`. Volver a prenderla.
5. Clic en la barra de campaña → pestaña Contenido lista la actividad y el anuncio.
6. En Equipo: dar acceso a `prueba-equipo@example.com` y quitarlo.
7. Borrar actividad (toda la serie), anuncio y campaña de prueba desde sus ventanas.

- [ ] **Step 3: Corregir y cerrar**

Corrige lo que falle con el mínimo cambio, corre las pruebas y haz commit:

```bash
git add apps/web packages/db supabase
git commit -m "fix(web): ajustes de la prueba de la planeación"
```
