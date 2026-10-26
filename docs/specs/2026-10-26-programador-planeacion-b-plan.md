# Resultados reales de Meta (Plan B) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Conectar las cuentas publicitarias de Meta de cada marca, ligar cada anuncio planeado a su campaña real y mostrar gasto, alcance, clics y resultados comparados contra el presupuesto.

**Architecture:**
- **Base de datos:** `ad_accounts` guarda el token de usuario en Vault. Las tablas de resultados (`ad_insights_daily` y `ad_insights_totals`) solo las escribe el servidor.
- **Publishers:** `packages/publishers/src/meta/ads.ts` lista cuentas y campañas y lee insights, con pruebas MSW.
- **Worker:** el job `sync-ad-insights` sincroniza cada 3 horas o cuando alguien lo pide, con pruebas de lógica pura y una base falsa.
- **Web:**
  - La conexión existente agrega cuentas publicitarias.
  - La marca muestra sus cuentas.
  - El anuncio y la campaña ganan la pestaña "Resultados", calculada con funciones puras probadas.

**Tech Stack:** Supabase local (Postgres 17 + Vault), Graph API v26.0 (`/me/adaccounts`, `/{act}/campaigns`, `/{campaign}/insights`), Next.js 15.5, React 19, Tailwind 4, zod 4, MSW, Vitest.

**Spec:** `programador-redes/docs/specs/2026-10-26-programador-meta-ads-resultados.md`

---

## Reglas para quien ejecute

- **Dónde trabajar:** repo `/Users/javierlara/Documents/Claude/Projects/programador-redes`. Comandos desde la raíz.
- **Base de datos:**
  - **NUNCA** `supabase db reset`: borra las cuentas reales conectadas.
  - Las migraciones se aplican con `supabase migration up` y luego `pnpm db:types`.
  - `pnpm test:db` es seguro: limpia marcas `Prueba %` y correos `test-%@example.com`. Las marcas de prueba nuevas deben llamarse `Prueba …`.
- **Compilación:** **NUNCA** `next build`, porque rompe el servidor de desarrollo que está corriendo.
- **Meta:** no llamar a Meta real en pruebas automáticas; usar MSW o una función falsa. La prueba real la hace el controlador con permiso del usuario.
- **Clases:** `cn` solo concatena. Nunca pases en `className` una propiedad que el componente ya fija; usa sus variantes.
- **Commits:** en español, terminando con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/20261031000001_meta_ads.sql` | `ad_accounts`, resultados, columnas nuevas de `ad_plans` y `oauth_sessions`, triggers, permisos |
| `packages/db/src/ad-accounts.ts` | `upsertAdAccount` |
| `packages/db/tests/meta-ads.test.ts` | Pruebas de base de datos |
| `packages/publishers/src/meta/ads.ts` (+ `tests/meta/ads.test.ts`) | Cuentas, campañas e insights de Meta |
| `apps/worker/src/jobs/sync-ad-insights.ts` (+test) | Sincronización |
| `apps/web/src/lib/planning/results.ts` (+test) | Resultado por objetivo, presupuesto, moneda, estados |
| `apps/web/src/lib/meta-session.ts`, `api/oauth/meta/callback/route.ts`, `brands/[id]/connect/meta/*` | Conectar cuentas publicitarias |
| `apps/web/src/app/(app)/brands/[id]/ad-accounts.tsx`, `ad-account-actions.ts` | Sección "Cuentas publicitarias" |
| `apps/web/src/app/(app)/planning/meta-actions.ts`, `ad-results.tsx`, `ad-modal.tsx`, `campaign-modal.tsx` | Ligar y ver resultados |

---

### Task 1: Base de datos

**Files:**
- Create: `supabase/migrations/20261031000001_meta_ads.sql`
- Create: `packages/db/src/ad-accounts.ts`; Modify: `packages/db/src/index.ts`
- Create: `packages/db/tests/meta-ads.test.ts`
- Modify (generado): `packages/db/src/types.ts`

- [ ] **Step 1: Pruebas que fallan**

`packages/db/tests/meta-ads.test.ts`:

```ts
import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { upsertAdAccount } from '../src/ad-accounts'
import { readSecret } from '../src/vault'
import { admin, signedInClient } from './helpers'

let member: SupabaseClient<Database>
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
})

async function brand() {
  const { data } = await admin.from('brands').insert({ name: `Prueba ads ${randomUUID().slice(0, 8)}` }).select('id').single()
  return data!.id
}
const account = (brandId: string) =>
  upsertAdAccount(admin, { brandId, externalId: `act_${Date.now()}${Math.floor(Math.random() * 1000)}`, name: 'Cuenta', currency: 'MXN', accessToken: 'TOKEN-1', tokenExpiresAt: new Date(Date.now() + 86400000) })
async function adPlan(brandId: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await admin
    .from('ad_plans')
    .insert({ brand_id: brandId, name: 'Leads', objective: 'leads', budget_mxn: 300, starts_on: '2026-11-01', ...extra })
    .select('id')
    .single()
  if (error) throw error
  return data!.id
}

describe('cuentas publicitarias y resultados', () => {
  it('upsertAdAccount crea y reconecta sin duplicar, reemplazando el secreto', async () => {
    const brandId = await brand()
    const externalId = `act_${Date.now()}`
    const first = await upsertAdAccount(admin, { brandId, externalId, name: 'A', currency: 'MXN', accessToken: 'T1', tokenExpiresAt: null })
    const { data: before } = await admin.from('ad_accounts').select('access_token_secret_id').eq('id', first).single()
    const second = await upsertAdAccount(admin, { brandId, externalId, name: 'A2', currency: 'MXN', accessToken: 'T2', tokenExpiresAt: null })
    expect(second).toBe(first)
    const { data: after } = await admin.from('ad_accounts').select('name, access_token_secret_id, status').eq('id', first).single()
    expect(after).toMatchObject({ name: 'A2', status: 'active' })
    expect(await readSecret(admin, after!.access_token_secret_id)).toBe('T2')
    expect(await readSecret(admin, before!.access_token_secret_id)).toBeNull()
  })

  it('el equipo lee la cuenta sin el id del secreto y no puede escribir', async () => {
    const brandId = await brand()
    await account(brandId)
    const { data, error } = await member.from('ad_accounts').select('id, name, currency, status').eq('brand_id', brandId)
    expect(error).toBeNull()
    expect(data).toHaveLength(1)
    const secret = await member.from('ad_accounts').select('access_token_secret_id').eq('brand_id', brandId)
    expect(secret.error).not.toBeNull()
    const insert = await member.from('ad_accounts').insert({ brand_id: brandId, external_id: 'act_1', name: 'x', currency: 'MXN', access_token_secret_id: randomUUID() })
    expect(insert.error).not.toBeNull()
  })

  it('los resultados son de solo lectura para el equipo', async () => {
    const brandId = await brand()
    const adId = await adPlan(brandId)
    const { error } = await admin.from('ad_insights_daily').insert({ ad_plan_id: adId, day: '2026-11-01', spend: 100 })
    expect(error).toBeNull()
    const { data } = await member.from('ad_insights_daily').select('spend').eq('ad_plan_id', adId)
    expect(data).toEqual([{ spend: 100 }])
    const write = await member.from('ad_insights_totals').insert({ ad_plan_id: adId, date_start: '2026-11-01', date_stop: '2026-11-02' })
    expect(write.error).not.toBeNull()
  })

  it('un anuncio no puede usar la cuenta publicitaria de otra marca', async () => {
    const [a, b] = [await brand(), await brand()]
    const accountOfB = await account(b)
    const adId = await adPlan(a)
    const { error } = await member.from('ad_plans').update({ ad_account_id: accountOfB, meta_campaign_id: '123' }).eq('id', adId)
    expect(error).not.toBeNull()
  })

  it('cambiar la campaña de Meta borra los resultados viejos', async () => {
    const brandId = await brand()
    const accountId = await account(brandId)
    const adId = await adPlan(brandId, { ad_account_id: accountId, meta_campaign_id: '111' })
    await admin.from('ad_insights_daily').insert({ ad_plan_id: adId, day: '2026-11-01', spend: 5 })
    await admin.from('ad_insights_totals').insert({ ad_plan_id: adId, date_start: '2026-11-01', date_stop: '2026-11-01', spend: 5 })
    await admin.from('ad_plans').update({ insights_synced_at: new Date().toISOString() }).eq('id', adId)
    const { error } = await member.from('ad_plans').update({ meta_campaign_id: '222', meta_campaign_name: 'Otra' }).eq('id', adId)
    expect(error).toBeNull()
    expect((await admin.from('ad_insights_daily').select('day').eq('ad_plan_id', adId)).data).toEqual([])
    expect((await admin.from('ad_insights_totals').select('ad_plan_id').eq('ad_plan_id', adId)).data).toEqual([])
    expect((await admin.from('ad_plans').select('insights_synced_at').eq('id', adId).single()).data!.insights_synced_at).toBeNull()
  })

  it('al quitar la cuenta, el anuncio se queda sin cuenta y el secreto se borra', async () => {
    const brandId = await brand()
    const accountId = await account(brandId)
    const { data: acc } = await admin.from('ad_accounts').select('access_token_secret_id').eq('id', accountId).single()
    const adId = await adPlan(brandId, { ad_account_id: accountId, meta_campaign_id: '111' })
    await admin.from('ad_accounts').delete().eq('id', accountId)
    const { data } = await admin.from('ad_plans').select('ad_account_id, meta_campaign_id').eq('id', adId).single()
    expect(data!.ad_account_id).toBeNull()
    expect(await readSecret(admin, acc!.access_token_secret_id)).toBeNull()
  })

  it('el equipo puede pedir "actualizar ahora"', async () => {
    const brandId = await brand()
    const adId = await adPlan(brandId)
    const { error } = await member.from('ad_plans').update({ insights_requested_at: new Date().toISOString() }).eq('id', adId)
    expect(error).toBeNull()
  })
})
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm test:db`
Expected: los 7 casos nuevos fallan; las 80 pruebas anteriores pasan.

- [ ] **Step 3: Migración y helper**

`supabase/migrations/20261031000001_meta_ads.sql`:

```sql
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

create table public.ad_insights_daily (
  ad_plan_id uuid not null references public.ad_plans (id) on delete cascade,
  day date not null,
  spend numeric(14, 2) not null default 0,
  impressions bigint not null default 0,
  reach bigint not null default 0,
  clicks bigint not null default 0,
  link_clicks bigint not null default 0,
  leads bigint not null default 0,
  purchases bigint not null default 0,
  engagements bigint not null default 0,
  primary key (ad_plan_id, day)
);

-- Totales del rango (el alcance no se puede sumar por día).
create table public.ad_insights_totals (
  ad_plan_id uuid primary key references public.ad_plans (id) on delete cascade,
  date_start date not null,
  date_stop date not null,
  spend numeric(14, 2) not null default 0,
  impressions bigint not null default 0,
  reach bigint not null default 0,
  clicks bigint not null default 0,
  link_clicks bigint not null default 0,
  leads bigint not null default 0,
  purchases bigint not null default 0,
  engagements bigint not null default 0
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
```

`packages/db/src/ad-accounts.ts`:

```ts
import type { Db } from './client'
import { deleteSecret, storeSecret } from './vault'

export interface AdAccountInput {
  brandId: string
  externalId: string
  name: string
  currency: string
  accessToken: string
  tokenExpiresAt: Date | null
}

/** Crea o reconecta una cuenta publicitaria. El token va a Vault; un trigger borra el secreto reemplazado. */
export async function upsertAdAccount(db: Db, input: AdAccountInput): Promise<string> {
  const { data: existing, error: selectError } = await db
    .from('ad_accounts')
    .select('id')
    .eq('brand_id', input.brandId)
    .eq('external_id', input.externalId)
    .maybeSingle()
  if (selectError) throw selectError

  const secretId = await storeSecret(db, input.accessToken)
  const fields = {
    brand_id: input.brandId,
    external_id: input.externalId,
    name: input.name,
    currency: input.currency,
    access_token_secret_id: secretId,
    token_expires_at: input.tokenExpiresAt?.toISOString() ?? null,
    status: 'active' as const,
    last_error: null,
  }
  try {
    if (existing) {
      const { error } = await db.from('ad_accounts').update(fields).eq('id', existing.id)
      if (error) throw error
      return existing.id
    }
    const { data, error } = await db.from('ad_accounts').insert(fields).select('id').single()
    if (error) throw error
    return data.id
  } catch (err) {
    await deleteSecret(db, secretId)
    throw err
  }
}
```

En `packages/db/src/index.ts` agrega `export * from './ad-accounts'`.

Aplica y regenera tipos:

```bash
supabase migration up
pnpm db:types
```

- [ ] **Step 4: Verificar**

Run: `pnpm test:db && pnpm typecheck`
Expected: 87 pruebas de base de datos pasan; typecheck limpio. Confirma que tus datos siguen: `docker exec supabase_db_programador-redes psql -U postgres -d postgres -Atc "select count(*) from social_accounts"` debe dar el mismo número que antes.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261031000001_meta_ads.sql packages/db
git commit -m "feat(db): cuentas publicitarias de Meta y resultados de anuncios"
```

---

### Task 2: Leer Meta (cuentas, campañas e insights)

**Files:**
- Create: `packages/publishers/src/meta/ads.ts`
- Modify: `packages/publishers/src/meta/oauth.ts` (`ads_read` en `META_SCOPES`)
- Modify: `packages/publishers/src/index.ts`
- Create: `packages/publishers/tests/meta/ads.test.ts`

- [ ] **Step 1: Pruebas que fallan**

`packages/publishers/tests/meta/ads.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient, GraphError } from '../../src/meta/graph'
import { fetchCampaignInsights, isMetaTokenError, listAdAccounts, listCampaigns, parseInsight } from '../../src/meta/ads'
import { server, useMsw } from '../msw'

useMsw()
const client = () => createGraphClient({ version: 'v26.0' })
const G = 'https://graph.facebook.com/v26.0'

describe('Meta Ads', () => {
  it('lista cuentas publicitarias con paginación', async () => {
    server.use(
      http.get(`${G}/me/adaccounts`, ({ request }) => {
        const p = new URL(request.url).searchParams
        expect(p.get('access_token')).toBe('U')
        return HttpResponse.json(
          p.get('after') === 'c1'
            ? { data: [{ id: 'act_2', name: 'Dos', currency: 'USD', account_status: 2 }] }
            : { data: [{ id: 'act_1', name: 'Uno', currency: 'MXN', account_status: 1 }], paging: { cursors: { after: 'c1' }, next: `${G}/me/adaccounts?after=c1` } },
        )
      }),
    )
    expect(await listAdAccounts(client(), 'U')).toEqual([
      { id: 'act_1', name: 'Uno', currency: 'MXN', active: true },
      { id: 'act_2', name: 'Dos', currency: 'USD', active: false },
    ])
  })

  it('lista campañas de una cuenta', async () => {
    server.use(http.get(`${G}/act_1/campaigns`, () => HttpResponse.json({ data: [{ id: '9', name: 'Leads', effective_status: 'ACTIVE', objective: 'OUTCOME_LEADS' }] })))
    expect(await listCampaigns(client(), 'U', 'act_1')).toEqual([{ id: '9', name: 'Leads', status: 'ACTIVE', objective: 'OUTCOME_LEADS' }])
  })

  it('lee una fila de insights con sus acciones', () => {
    expect(
      parseInsight(
        {
          date_start: '2026-11-01', date_stop: '2026-11-01', spend: '120.50', impressions: '1000', reach: '800', clicks: '40', inline_link_clicks: '30',
          actions: [
            { action_type: 'onsite_conversion.lead_grouped', value: '4' },
            { action_type: 'lead', value: '5' },
            { action_type: 'post_engagement', value: '60' },
            { action_type: 'offsite_conversion.fb_pixel_purchase', value: '2' },
          ],
        },
        true,
      ),
    ).toEqual({ day: '2026-11-01', spend: 120.5, impressions: 1000, reach: 800, clicks: 40, linkClicks: 30, leads: 5, purchases: 2, engagements: 60 })
    expect(parseInsight({ date_start: '2026-11-01', date_stop: '2026-11-30' }, false)).toEqual({
      day: null, spend: 0, impressions: 0, reach: 0, clicks: 0, linkClicks: 0, leads: 0, purchases: 0, engagements: 0,
    })
  })

  it('pide insights diarios o totales del rango', async () => {
    server.use(
      http.get(`${G}/9/insights`, ({ request }) => {
        const p = new URL(request.url).searchParams
        expect(JSON.parse(p.get('time_range')!)).toEqual({ since: '2026-11-01', until: '2026-11-02' })
        const daily = p.get('time_increment') === '1'
        return HttpResponse.json({
          data: daily
            ? [{ date_start: '2026-11-01', date_stop: '2026-11-01', spend: '10' }, { date_start: '2026-11-02', date_stop: '2026-11-02', spend: '20' }]
            : [{ date_start: '2026-11-01', date_stop: '2026-11-02', spend: '30', reach: '500' }],
        })
      }),
    )
    const daily = await fetchCampaignInsights(client(), 'U', '9', '2026-11-01', '2026-11-02', true)
    expect(daily.map((r) => [r.day, r.spend])).toEqual([['2026-11-01', 10], ['2026-11-02', 20]])
    const totals = await fetchCampaignInsights(client(), 'U', '9', '2026-11-01', '2026-11-02', false)
    expect(totals).toEqual([expect.objectContaining({ day: null, spend: 30, reach: 500 })])
  })

  it('reconoce un token vencido o revocado', () => {
    expect(isMetaTokenError(new GraphError('x', 400, 190))).toBe(true)
    expect(isMetaTokenError(new GraphError('x', 400, 100))).toBe(false)
    expect(isMetaTokenError(new Error('x'))).toBe(false)
  })
})
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @programador/publishers test -- tests/meta/ads.test.ts`
Expected: FAIL (no existe `../../src/meta/ads`).

- [ ] **Step 3: Implementación**

`packages/publishers/src/meta/ads.ts`:

```ts
import { GraphError, type GraphClient } from './graph'

interface Paged<T> {
  data: T[]
  paging?: { next?: string; cursors?: { after?: string } }
}

/** Recorre todas las páginas (máximo 20) de una lista de Graph. */
async function all<T>(fetchPage: (after: string | undefined) => Promise<Paged<T>>): Promise<T[]> {
  const out: T[] = []
  let after: string | undefined
  for (let i = 0; i < 20; i++) {
    const page = await fetchPage(after)
    out.push(...page.data)
    after = page.paging?.next ? page.paging.cursors?.after : undefined
    if (!after) break
  }
  return out
}

export interface MetaAdAccount {
  id: string
  name: string
  currency: string
  /** account_status 1 = activa. */
  active: boolean
}

export async function listAdAccounts(client: GraphClient, userToken: string): Promise<MetaAdAccount[]> {
  const rows = await all((after) =>
    client.get<Paged<{ id: string; name: string; currency: string; account_status: number }>>('me/adaccounts', {
      fields: 'id,name,currency,account_status', limit: 100, after, access_token: userToken,
    }),
  )
  return rows.map((a) => ({ id: a.id, name: a.name, currency: a.currency, active: a.account_status === 1 }))
}

export interface MetaCampaign {
  id: string
  name: string
  status: string
  objective: string
}

export async function listCampaigns(client: GraphClient, userToken: string, adAccountId: string): Promise<MetaCampaign[]> {
  const rows = await all((after) =>
    client.get<Paged<{ id: string; name: string; effective_status: string; objective: string }>>(`${adAccountId}/campaigns`, {
      fields: 'id,name,effective_status,objective', limit: 200, after, access_token: userToken,
    }),
  )
  return rows.map((c) => ({ id: c.id, name: c.name, status: c.effective_status, objective: c.objective }))
}

export interface InsightRow {
  /** Día (diarios) o null (totales del rango). */
  day: string | null
  spend: number
  impressions: number
  reach: number
  clicks: number
  linkClicks: number
  leads: number
  purchases: number
  engagements: number
}

interface RawInsight {
  date_start: string
  date_stop: string
  spend?: string
  impressions?: string
  reach?: string
  clicks?: string
  inline_link_clicks?: string
  actions?: { action_type: string; value: string }[]
}

/** Toma el primer tipo de acción presente: los agregados ('lead', 'purchase') ya incluyen los específicos. */
function action(actions: RawInsight['actions'], types: string[]): number {
  for (const type of types) {
    const found = actions?.find((a) => a.action_type === type)
    if (found) return Number(found.value)
  }
  return 0
}

export function parseInsight(r: RawInsight, daily: boolean): InsightRow {
  return {
    day: daily ? r.date_start : null,
    spend: Number(r.spend ?? 0),
    impressions: Number(r.impressions ?? 0),
    reach: Number(r.reach ?? 0),
    clicks: Number(r.clicks ?? 0),
    linkClicks: Number(r.inline_link_clicks ?? 0),
    leads: action(r.actions, ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead']),
    purchases: action(r.actions, ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase']),
    engagements: action(r.actions, ['post_engagement', 'page_engagement']),
  }
}

/** Insights de una campaña entre dos días (YYYY-MM-DD), por día o en un solo total. */
export async function fetchCampaignInsights(client: GraphClient, userToken: string, campaignId: string, since: string, until: string, daily: boolean): Promise<InsightRow[]> {
  const rows = await all((after) =>
    client.get<Paged<RawInsight>>(`${campaignId}/insights`, {
      fields: 'spend,impressions,reach,clicks,inline_link_clicks,actions',
      time_range: JSON.stringify({ since, until }),
      time_increment: daily ? 1 : 'all_days',
      limit: 100,
      after,
      access_token: userToken,
    }),
  )
  return rows.map((r) => parseInsight(r, daily))
}

/** 190 = token inválido, vencido o revocado; 102 = sesión inválida. */
export function isMetaTokenError(err: unknown): boolean {
  return err instanceof GraphError && (err.code === 190 || err.code === 102)
}
```

En `packages/publishers/src/meta/oauth.ts`, agrega `'ads_read',` al final de `META_SCOPES`. En `packages/publishers/src/index.ts` agrega `export * from './meta/ads'`.

Si `tests/meta/oauth.test.ts` compara la lista exacta de permisos, actualiza esa expectativa con `ads_read` (es el cambio intencional).

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/publishers test && pnpm typecheck`
Expected: 169 pasan (+1 skipped); typecheck limpio.

- [ ] **Step 5: Commit**

```bash
git add packages/publishers
git commit -m "feat(publishers): leer cuentas publicitarias, campañas e insights de Meta"
```

---

### Task 3: Sincronización en el worker

**Files:**
- Create: `apps/worker/src/jobs/sync-ad-insights.ts`, `apps/worker/src/jobs/sync-ad-insights.test.ts`
- Modify: `apps/worker/src/index.ts`

- [ ] **Step 1: Pruebas que fallan**

`apps/worker/src/jobs/sync-ad-insights.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest'
import { GraphError, type InsightRow } from '@programador/publishers'
import type { Db } from '@programador/db'
import { needsSync, syncAdInsights, syncRange, type AdToSync } from './sync-ad-insights'

const now = new Date('2026-11-10T18:00:00Z')
const ad = (over: Partial<AdToSync> = {}): AdToSync => ({
  id: 'ad1', ad_account_id: 'acc1', meta_campaign_id: '9', starts_on: '2026-11-01', ends_on: null,
  insights_synced_at: null, insights_requested_at: null, ...over,
})
const row = (over: Partial<InsightRow> = {}): InsightRow => ({ day: null, spend: 0, impressions: 0, reach: 0, clicks: 0, linkClicks: 0, leads: 0, purchases: 0, engagements: 0, ...over })

describe('qué anuncios sincronizar', () => {
  it('nunca sincronizado, viejo o pedido a mano', () => {
    expect(needsSync(ad(), now)).toBe(true)
    expect(needsSync(ad({ insights_synced_at: '2026-11-10T17:00:00Z' }), now)).toBe(false)
    expect(needsSync(ad({ insights_synced_at: '2026-11-10T14:00:00Z' }), now)).toBe(true)
    expect(needsSync(ad({ insights_synced_at: '2026-11-10T17:00:00Z', insights_requested_at: '2026-11-10T17:30:00Z' }), now)).toBe(true)
  })
  it('no los que no empiezan o terminaron hace más de 7 días y ya tienen datos', () => {
    expect(needsSync(ad({ starts_on: '2026-11-11' }), now)).toBe(false)
    expect(needsSync(ad({ ends_on: '2026-11-01', insights_synced_at: '2026-11-05T00:00:00Z' }), now)).toBe(false)
    expect(needsSync(ad({ ends_on: '2026-11-01' }), now)).toBe(true)
  })
  it('rango: desde el inicio (máximo 90 días) hasta hoy o el fin', () => {
    expect(syncRange(ad(), now)).toEqual({ since: '2026-11-01', until: '2026-11-10' })
    expect(syncRange(ad({ starts_on: '2026-01-01' }), now)).toEqual({ since: '2026-08-13', until: '2026-11-10' })
    expect(syncRange(ad({ ends_on: '2026-11-05' }), now)).toEqual({ since: '2026-11-01', until: '2026-11-05' })
  })
})

function fakeDb(state: { ad_plans: AdToSync[]; ad_accounts: { id: string; status: string; token_expires_at: string | null; access_token_secret_id: string }[] }) {
  const writes: { table: string; op: string; value: unknown; id?: string }[] = []
  const query = (result: unknown) => {
    const p = Promise.resolve(result) as Promise<unknown> & Record<string, () => unknown>
    for (const m of ['select', 'not', 'in', 'eq']) p[m] = () => p
    return p
  }
  const db = {
    from: (table: keyof typeof state | string) => ({
      select: () => query({ data: (state as Record<string, unknown>)[table] ?? [], error: null }),
      update: (value: unknown) => ({ eq: (_c: string, id: string) => { writes.push({ table, op: 'update', value, id }); return Promise.resolve({ error: null }) } }),
      upsert: (value: unknown) => { writes.push({ table, op: 'upsert', value }); return Promise.resolve({ error: null }) },
    }),
    rpc: async (name: string) => (name === 'vault_read_secret' ? { data: 'TOKEN', error: null } : { data: null, error: null }),
  }
  return { db: db as unknown as Db, writes }
}

describe('syncAdInsights', () => {
  it('guarda diarios y totales y limpia el error', async () => {
    const { db, writes } = fakeDb({ ad_plans: [ad()], ad_accounts: [{ id: 'acc1', status: 'active', token_expires_at: null, access_token_secret_id: 's1' }] })
    const fetchInsights = vi.fn(async (_g, token: string, _c, _s, _u, daily: boolean) => {
      expect(token).toBe('TOKEN')
      return daily ? [row({ day: '2026-11-01', spend: 10 }), row({ day: '2026-11-02', spend: 20 })] : [row({ spend: 30, reach: 500 })]
    })
    await syncAdInsights({ db, graph: {} as never, fetchInsights }, now)
    const daily = writes.find((w) => w.table === 'ad_insights_daily')!.value as { day: string; spend: number }[]
    expect(daily.map((d) => [d.day, d.spend])).toEqual([['2026-11-01', 10], ['2026-11-02', 20]])
    expect(writes.find((w) => w.table === 'ad_insights_totals')!.value).toMatchObject({ ad_plan_id: 'ad1', spend: 30, reach: 500, date_start: '2026-11-01', date_stop: '2026-11-10' })
    expect(writes.find((w) => w.table === 'ad_plans')!.value).toMatchObject({ insights_error: null })
  })

  it('un token rechazado marca la cuenta para reconectar y el anuncio con error, sin detener a los demás', async () => {
    const { db, writes } = fakeDb({
      ad_plans: [ad(), ad({ id: 'ad2', ad_account_id: 'acc2' })],
      ad_accounts: [
        { id: 'acc1', status: 'active', token_expires_at: null, access_token_secret_id: 's1' },
        { id: 'acc2', status: 'active', token_expires_at: null, access_token_secret_id: 's2' },
      ],
    })
    const fetchInsights = vi.fn(async (_g, _t, _c, _s, _u, _d) => {
      if (fetchInsights.mock.calls.length <= 2) throw new GraphError('Session expired', 400, 190)
      return [row({ day: '2026-11-01', spend: 1 })]
    })
    await syncAdInsights({ db, graph: {} as never, fetchInsights }, now)
    expect(writes.find((w) => w.table === 'ad_accounts' && w.id === 'acc1')!.value).toMatchObject({ status: 'needs_reconnect' })
    expect(writes.find((w) => w.table === 'ad_plans' && w.id === 'ad1')!.value).toMatchObject({ insights_error: expect.stringContaining('Reconecta') })
    expect(writes.some((w) => w.table === 'ad_insights_daily')).toBe(true)
  })

  it('una cuenta vencida no llama a Meta', async () => {
    const { db, writes } = fakeDb({ ad_plans: [ad()], ad_accounts: [{ id: 'acc1', status: 'active', token_expires_at: '2026-11-01T00:00:00Z', access_token_secret_id: 's1' }] })
    const fetchInsights = vi.fn()
    await syncAdInsights({ db, graph: {} as never, fetchInsights }, now)
    expect(fetchInsights).not.toHaveBeenCalled()
    expect(writes.find((w) => w.table === 'ad_accounts')!.value).toMatchObject({ status: 'needs_reconnect' })
  })
})
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @programador/worker test -- src/jobs/sync-ad-insights.test.ts`
Expected: FAIL (no existe el módulo).

- [ ] **Step 3: Implementación**

`apps/worker/src/jobs/sync-ad-insights.ts`:

```ts
import { readSecret, type Db } from '@programador/db'
import { fetchCampaignInsights, isMetaTokenError, type GraphClient, type InsightRow } from '@programador/publishers'

const STALE_MS = 3 * 60 * 60_000
const MAX_DAYS = 90
const DAY_MS = 86_400_000
const RECONNECT = 'Reconecta la cuenta publicitaria de Meta.'

export interface AdToSync {
  id: string
  ad_account_id: string
  meta_campaign_id: string
  starts_on: string
  ends_on: string | null
  insights_synced_at: string | null
  insights_requested_at: string | null
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10)
const shiftDay = (day: string, n: number) => dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS))

export function needsSync(ad: AdToSync, now: Date): boolean {
  const synced = ad.insights_synced_at ? Date.parse(ad.insights_synced_at) : null
  if (ad.insights_requested_at && (synced === null || Date.parse(ad.insights_requested_at) > synced)) return true
  const today = dayOf(now)
  if (ad.starts_on > today) return false
  if (synced !== null && ad.ends_on && ad.ends_on < shiftDay(today, -7)) return false
  return synced === null || now.getTime() - synced > STALE_MS
}

export function syncRange(ad: Pick<AdToSync, 'starts_on' | 'ends_on'>, now: Date): { since: string; until: string } {
  const today = dayOf(now)
  const floor = shiftDay(today, -(MAX_DAYS - 1))
  return {
    since: ad.starts_on > floor ? ad.starts_on : floor,
    until: ad.ends_on && ad.ends_on < today ? ad.ends_on : today,
  }
}

const metrics = (r: InsightRow) => ({
  spend: r.spend, impressions: r.impressions, reach: r.reach, clicks: r.clicks,
  link_clicks: r.linkClicks, leads: r.leads, purchases: r.purchases, engagements: r.engagements,
})

type FetchInsights = typeof fetchCampaignInsights

/** Trae de Meta los resultados de los anuncios ligados que lo necesitan (máximo `limit` por vuelta). */
export async function syncAdInsights(
  { db, graph, fetchInsights = fetchCampaignInsights }: { db: Db; graph: GraphClient; fetchInsights?: FetchInsights },
  now = new Date(),
  limit = 20,
): Promise<void> {
  const { data: rows, error } = await db
    .from('ad_plans')
    .select('id, ad_account_id, meta_campaign_id, starts_on, ends_on, insights_synced_at, insights_requested_at')
    .not('meta_campaign_id', 'is', null)
    .not('ad_account_id', 'is', null)
  if (error) throw error
  const due = ((rows ?? []) as AdToSync[]).filter((a) => needsSync(a, now)).slice(0, limit)
  if (!due.length) return

  const markReconnect = async (accountId: string, message: string) => {
    await db.from('ad_accounts').update({ status: 'needs_reconnect', last_error: message }).eq('id', accountId)
  }

  const tokens = new Map<string, string | null>()
  const { data: accounts, error: accountsError } = await db
    .from('ad_accounts')
    .select('id, status, token_expires_at, access_token_secret_id')
    .in('id', [...new Set(due.map((a) => a.ad_account_id))])
  if (accountsError) throw accountsError
  for (const acc of accounts ?? []) {
    const expired = acc.token_expires_at !== null && Date.parse(acc.token_expires_at) <= now.getTime()
    if (acc.status !== 'active' || expired) {
      if (acc.status === 'active') await markReconnect(acc.id, 'El acceso a Meta venció.')
      tokens.set(acc.id, null)
    } else {
      tokens.set(acc.id, await readSecret(db, acc.access_token_secret_id))
    }
  }

  for (const ad of due) {
    const stamp = now.toISOString()
    const token = tokens.get(ad.ad_account_id)
    if (!token) {
      await db.from('ad_plans').update({ insights_error: RECONNECT, insights_synced_at: stamp }).eq('id', ad.id)
      continue
    }
    const { since, until } = syncRange(ad, now)
    try {
      const [daily, totals] = await Promise.all([
        fetchInsights(graph, token, ad.meta_campaign_id, since, until, true),
        fetchInsights(graph, token, ad.meta_campaign_id, since, until, false),
      ])
      if (daily.length) {
        const { error: dailyError } = await db.from('ad_insights_daily').upsert(daily.map((r) => ({ ad_plan_id: ad.id, day: r.day!, ...metrics(r) })))
        if (dailyError) throw dailyError
      }
      const total = totals[0] ?? { day: null, spend: 0, impressions: 0, reach: 0, clicks: 0, linkClicks: 0, leads: 0, purchases: 0, engagements: 0 }
      const { error: totalsError } = await db.from('ad_insights_totals').upsert({ ad_plan_id: ad.id, date_start: since, date_stop: until, ...metrics(total) })
      if (totalsError) throw totalsError
      await db.from('ad_plans').update({ insights_synced_at: stamp, insights_error: null }).eq('id', ad.id)
      await db.from('ad_accounts').update({ last_synced_at: stamp, last_error: null }).eq('id', ad.ad_account_id)
      console.log(`[sync-ad-insights] ${ad.id} ${since}..${until} gasto ${total.spend}`)
    } catch (err) {
      const tokenProblem = isMetaTokenError(err)
      if (tokenProblem) {
        await markReconnect(ad.ad_account_id, 'Meta rechazó el acceso.')
        tokens.set(ad.ad_account_id, null)
      }
      const message = tokenProblem ? RECONNECT : (err instanceof Error ? err.message : String(err)).slice(0, 500)
      await db.from('ad_plans').update({ insights_error: message, insights_synced_at: stamp }).eq('id', ad.id)
      console.error(`[sync-ad-insights] ${ad.id}: ${message}`)
    }
  }
}
```

En `apps/worker/src/index.ts`, importa `syncAdInsights` desde `./jobs/sync-ad-insights` y agrega a la lista de `runForever`:

```ts
    { name: 'sync-ad-insights', run: () => syncAdInsights({ db, graph }) },
```

(El job consulta una tabla pequeña en cada vuelta; solo llama a Meta cuando un anuncio lo necesita, así "Actualizar ahora" se atiende en la siguiente vuelta.)

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/worker test && pnpm typecheck`
Expected: 69 + 6 = 75 pasan; typecheck limpio. Si el falso `fakeDb` no satisface algún tipo, ajusta solo los casts de la prueba.

- [ ] **Step 5: Commit**

```bash
git add apps/worker
git commit -m "feat(worker): sincronizar resultados de anuncios desde Meta"
```

---

### Task 4: Cálculos de resultados en la web

**Files:**
- Create: `apps/web/src/lib/planning/results.ts`, `apps/web/src/lib/planning/results.test.ts`

- [ ] **Step 1: Pruebas que fallan**

`apps/web/src/lib/planning/results.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { accountState, costPerResult, money, plannedToDate, resultFor, timeAgo, type InsightTotals } from './results'

const t: InsightTotals = { spend: 900, impressions: 10000, reach: 6000, clicks: 300, linkClicks: 200, leads: 30, purchases: 3, engagements: 450 }
const now = new Date('2026-11-10T18:00:00Z')

describe('resultados', () => {
  it('el resultado depende del objetivo', () => {
    expect(resultFor('awareness', t)).toBe(6000)
    expect(resultFor('traffic', t)).toBe(200)
    expect(resultFor('engagement', t)).toBe(450)
    expect(resultFor('leads', t)).toBe(30)
    expect(resultFor('sales', t)).toBe(3)
  })
  it('costo por resultado', () => {
    expect(costPerResult(900, 30)).toBe(30)
    expect(costPerResult(900, 0)).toBeNull()
  })
  it('presupuesto planeado a la fecha', () => {
    expect(plannedToDate({ budgetType: 'daily', budget: 300, startsOn: '2026-11-01', endsOn: null }, '2026-11-10')).toBe(3000)
    expect(plannedToDate({ budgetType: 'daily', budget: 300, startsOn: '2026-11-01', endsOn: '2026-11-05' }, '2026-11-10')).toBe(1500)
    expect(plannedToDate({ budgetType: 'daily', budget: 300, startsOn: '2026-11-20', endsOn: null }, '2026-11-10')).toBe(0)
    expect(plannedToDate({ budgetType: 'total', budget: 5000, startsOn: '2026-11-01', endsOn: null }, '2026-11-10')).toBe(5000)
  })
  it('moneda: pesos con símbolo, otras con su código', () => {
    expect(money(3000, 'MXN')).toBe('$3,000')
    expect(money(12.5, 'MXN')).toBe('$12.50')
    expect(money(100, 'USD')).toContain('USD')
  })
  it('estado de la cuenta publicitaria', () => {
    expect(accountState({ status: 'active', tokenExpiresAt: null }, now)).toEqual({ tone: 'success', label: 'Conectada' })
    expect(accountState({ status: 'active', tokenExpiresAt: '2026-11-13T18:00:00Z' }, now)).toEqual({ tone: 'active', label: 'Vence en 3 días' })
    expect(accountState({ status: 'active', tokenExpiresAt: '2026-11-01T00:00:00Z' }, now)).toEqual({ tone: 'danger', label: 'Reconectar' })
    expect(accountState({ status: 'needs_reconnect', tokenExpiresAt: null }, now)).toEqual({ tone: 'danger', label: 'Reconectar' })
  })
  it('hace cuánto se actualizó', () => {
    expect(timeAgo(null, now)).toBe('Sin actualizar')
    expect(timeAgo('2026-11-10T17:55:00Z', now)).toBe('Actualizado hace 5 min')
    expect(timeAgo('2026-11-10T15:00:00Z', now)).toBe('Actualizado hace 3 h')
    expect(timeAgo('2026-11-08T18:00:00Z', now)).toBe('Actualizado hace 2 días')
  })
})
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @programador/web test -- src/lib/planning/results.test.ts`
Expected: FAIL (no existe el módulo).

- [ ] **Step 3: Implementación**

`apps/web/src/lib/planning/results.ts`:

```ts
import type { Tone } from '@/lib/ui/tone'
import type { AdBudgetType, AdObjective } from './constants'

export interface InsightTotals {
  spend: number
  impressions: number
  reach: number
  clicks: number
  linkClicks: number
  leads: number
  purchases: number
  engagements: number
}

export const RESULT_LABEL: Record<AdObjective, string> = {
  awareness: 'Alcance',
  traffic: 'Clics al enlace',
  engagement: 'Interacciones',
  leads: 'Clientes potenciales',
  sales: 'Compras',
}

export function resultFor(objective: AdObjective, t: InsightTotals): number {
  switch (objective) {
    case 'awareness': return t.reach
    case 'traffic': return t.linkClicks
    case 'engagement': return t.engagements
    case 'leads': return t.leads
    case 'sales': return t.purchases
  }
}

export function costPerResult(spend: number, result: number): number | null {
  return result > 0 ? spend / result : null
}

const DAY_MS = 86_400_000
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)

/** Lo que se debería haber gastado hasta hoy según el plan. */
export function plannedToDate(b: { budgetType: AdBudgetType; budget: number; startsOn: string; endsOn: string | null }, today: string): number {
  if (b.budgetType === 'total') return b.budget
  if (today < b.startsOn) return 0
  const end = b.endsOn && b.endsOn < today ? b.endsOn : today
  return b.budget * (daysBetween(b.startsOn, end) + 1)
}

export function money(amount: number, currency: string): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency,
    currencyDisplay: currency === 'MXN' ? 'narrowSymbol' : 'code',
    minimumFractionDigits: Number.isInteger(amount) || amount >= 100 ? 0 : 2,
    maximumFractionDigits: amount >= 100 ? 0 : 2,
  }).format(amount)
}

export function accountState(a: { status: string; tokenExpiresAt: string | null }, now: Date): { tone: Tone; label: string } {
  if (a.status !== 'active') return { tone: 'danger', label: 'Reconectar' }
  if (!a.tokenExpiresAt) return { tone: 'success', label: 'Conectada' }
  const days = Math.ceil((Date.parse(a.tokenExpiresAt) - now.getTime()) / DAY_MS)
  if (days <= 0) return { tone: 'danger', label: 'Reconectar' }
  if (days <= 7) return { tone: 'active', label: `Vence en ${days} ${days === 1 ? 'día' : 'días'}` }
  return { tone: 'success', label: 'Conectada' }
}

export function timeAgo(iso: string | null, now: Date): string {
  if (!iso) return 'Sin actualizar'
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000))
  if (minutes < 60) return `Actualizado hace ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `Actualizado hace ${hours} h`
  const days = Math.round(hours / 24)
  return `Actualizado hace ${days} ${days === 1 ? 'día' : 'días'}`
}
```

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck`
Expected: 74 + 6 = 80 pasan; typecheck limpio. Si `money` da otra forma en tu Node para MXN, ajusta las opciones de `Intl` hasta que salgan `$3,000` y `$12.50`, sin cambiar la prueba.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/planning/results.ts apps/web/src/lib/planning/results.test.ts
git commit -m "feat(web): cálculos de resultados de anuncios (objetivo, presupuesto, moneda, vencimiento)"
```

---

### Task 5: Conectar cuentas publicitarias

**Files:**
- Modify: `apps/web/src/app/api/oauth/meta/callback/route.ts`
- Modify: `apps/web/src/lib/meta-session.ts`
- Modify: `apps/web/src/app/(app)/brands/[id]/connect/meta/page.tsx`, `actions.ts`
- Create: `apps/web/src/app/(app)/brands/[id]/ad-accounts.tsx`, `apps/web/src/app/(app)/brands/[id]/ad-account-actions.ts`
- Modify: `apps/web/src/app/(app)/brands/[id]/page.tsx`

- [ ] **Step 1: Sesión con vencimiento y cuentas publicitarias**

En `apps/web/src/app/api/oauth/meta/callback/route.ts`, el `insert` de `oauth_sessions` agrega `user_token_expires_at: token.expiresAt?.toISOString() ?? null`.

`apps/web/src/lib/meta-session.ts` (reemplazo completo):

```ts
import 'server-only'
import { readSecret } from '@programador/db'
import { discoverMetaAccounts, listAdAccounts, type MetaAdAccount, type MetaPage } from '@programador/publishers'
import { metaClient } from '@/lib/meta'
import { createService } from '@/lib/supabase/service'

export interface MetaSession {
  id: string
  brandId: string
  pages: MetaPage[]
  adAccounts: MetaAdAccount[]
  /** false si el usuario no dio el permiso ads_read (o Meta falló al listarlas). */
  adAccountsAvailable: boolean
  /** Solo para guardar las cuentas en el servidor; nunca se manda al navegador. */
  userToken: string
  tokenExpiresAt: Date | null
}

/** Carga una sesión de conexión vigente del usuario y lo que puede conectar (páginas, IG y cuentas publicitarias). */
export async function loadMetaSession(sessionId: string, userId: string): Promise<MetaSession | null> {
  const service = createService()
  const { data: session } = await service
    .from('oauth_sessions')
    .select('id, brand_id, user_token_secret_id, user_token_expires_at')
    .eq('id', sessionId)
    .eq('created_by', userId)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle()
  if (!session) return null
  const token = await readSecret(service, session.user_token_secret_id)
  if (!token) return null
  const client = metaClient()
  const [pages, adAccounts] = await Promise.all([
    discoverMetaAccounts(client, token),
    listAdAccounts(client, token).catch((err) => {
      console.error('[meta-session] no se pudieron listar cuentas publicitarias', err)
      return null
    }),
  ])
  return {
    id: session.id,
    brandId: session.brand_id,
    pages,
    adAccounts: adAccounts ?? [],
    adAccountsAvailable: adAccounts !== null,
    userToken: token,
    tokenExpiresAt: session.user_token_expires_at ? new Date(session.user_token_expires_at) : null,
  }
}

export async function closeMetaSession(session: Pick<MetaSession, 'id'>): Promise<void> {
  await createService().from('oauth_sessions').delete().eq('id', session.id)
}
```

- [ ] **Step 2: Elegir y guardar cuentas publicitarias**

En `apps/web/src/app/(app)/brands/[id]/connect/meta/actions.ts`:
- Importa `upsertAdAccount` de `@programador/db`.
- Dentro del `try`, después del `for (const page of session.pages) { … }`, agrega:

```ts
    for (const adAccount of session.adAccounts) {
      if (!selected.has(`adaccount:${adAccount.id}`)) continue
      await upsertAdAccount(service, {
        brandId: session.brandId,
        externalId: adAccount.id,
        name: adAccount.name,
        currency: adAccount.currency,
        accessToken: session.userToken,
        tokenExpiresAt: session.tokenExpiresAt,
      })
      count++
    }
```

En `apps/web/src/app/(app)/brands/[id]/connect/meta/page.tsx`, debajo del `<Card>` de páginas y antes del botón "Conectar seleccionadas", agrega:

```tsx
      <section className="space-y-2">
        <h2 className="text-section text-fg">Cuentas publicitarias</h2>
        {!session.adAccountsAvailable && (
          <Notice tone="active">No se pudieron leer tus cuentas publicitarias. Revisa que la configuración de inicio de sesión de tu app de Meta incluya el permiso ads_read y vuelve a conectar.</Notice>
        )}
        {session.adAccountsAvailable && session.adAccounts.length === 0 && (
          <p className="text-body text-muted">Tu usuario no tiene cuentas publicitarias.</p>
        )}
        {session.adAccounts.length > 0 && (
          <Card className="divide-y divide-line">
            {session.adAccounts.map((a) => (
              <label key={a.id} className="flex cursor-pointer items-center gap-3 p-3">
                <input type="checkbox" name="selected" value={`adaccount:${a.id}`} className="size-4 accent-pink" />
                <span className="text-group text-fg">{a.name}</span>
                <span className="font-mono text-meta text-muted">{a.id} · {a.currency}</span>
                {!a.active && <Badge tone="neutral">Inactiva</Badge>}
              </label>
            ))}
          </Card>
        )}
      </section>
```

(Agrega `Badge` al import de `@/components/ui`.)

- [ ] **Step 3: Sección de la marca**

`apps/web/src/app/(app)/brands/[id]/ad-account-actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

/** Quita una cuenta publicitaria de la marca (su secreto se borra por trigger). */
export async function removeAdAccount(brandId: string, adAccountId: string): Promise<{ error?: string }> {
  // RLS: si el usuario no es del equipo, no la ve y no se borra nada.
  const supabase = await createClient()
  const { data } = await supabase.from('ad_accounts').select('id').eq('id', adAccountId).eq('brand_id', brandId).maybeSingle()
  if (!data) return { error: 'La cuenta ya no existe.' }
  const { error } = await createService().from('ad_accounts').delete().eq('id', adAccountId)
  if (error) return { error: 'No se pudo quitar la cuenta.' }
  revalidatePath(`/brands/${brandId}`)
  return {}
}
```

`apps/web/src/app/(app)/brands/[id]/ad-accounts.tsx`:

```tsx
'use client'

import { useState, useTransition } from 'react'
import { Trash2 } from 'lucide-react'
import { Badge, Button, ListRow } from '@/components/ui'
import { accountState, timeAgo } from '@/lib/planning/results'
import { removeAdAccount } from './ad-account-actions'

export interface AdAccountView {
  id: string
  name: string
  externalId: string
  currency: string
  status: string
  tokenExpiresAt: string | null
  lastSyncedAt: string | null
  lastError: string | null
}

export function AdAccountsList({ brandId, accounts, nowIso }: { brandId: string; accounts: AdAccountView[]; nowIso: string }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const now = new Date(nowIso)
  return (
    <div className="space-y-2">
      {error && <p className="text-meta text-danger-text">{error}</p>}
      <ul className="space-y-2">
        {accounts.map((a) => {
          const state = accountState({ status: a.status, tokenExpiresAt: a.tokenExpiresAt }, now)
          return (
            <li key={a.id}>
              <ListRow
                thumb={<span className="font-mono text-badge text-muted">{a.currency}</span>}
                title={a.name}
                meta={<><span className="font-mono">{a.externalId}</span><span>· {timeAgo(a.lastSyncedAt, now)}</span>{a.lastError && <span className="text-danger-text">· {a.lastError}</span>}</>}
                aside={
                  <>
                    <Badge tone={state.tone}>{state.label}</Badge>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={pending}
                      onClick={() => confirm(`¿Quitar la cuenta ${a.name}? Los anuncios ligados se quedan sin cuenta.`) && start(async () => setError((await removeAdAccount(brandId, a.id)).error ?? null))}
                    >
                      <Trash2 aria-hidden />Quitar
                    </Button>
                  </>
                }
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}
```

En `apps/web/src/app/(app)/brands/[id]/page.tsx`:
- Después de cargar `accounts`, carga las cuentas publicitarias:

```tsx
  const { data: adAccounts } = await supabase
    .from('ad_accounts')
    .select('id, name, external_id, currency, status, token_expires_at, last_synced_at, last_error')
    .eq('brand_id', id)
    .order('name')
```

- Después de la sección "Cuentas conectadas", agrega:

```tsx
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-section text-fg">Cuentas publicitarias</h2>
          {adAccounts?.length ? connectMeta : null}
        </div>
        {adAccounts?.length ? (
          <AdAccountsList
            brandId={id}
            nowIso={new Date().toISOString()}
            accounts={adAccounts.map((a) => ({
              id: a.id, name: a.name, externalId: a.external_id, currency: a.currency, status: a.status,
              tokenExpiresAt: a.token_expires_at, lastSyncedAt: a.last_synced_at, lastError: a.last_error,
            }))}
          />
        ) : (
          <EmptyState title="Conecta la cuenta publicitaria" body="Con el mismo botón de Meta eliges también tus cuentas publicitarias para ver gasto y resultados." action={connectMeta} />
        )}
      </section>
```

(Importa `AdAccountsList` de `./ad-accounts`.)

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: 80 pasan; typecheck limpio; lint sin errores. La página de la marca muestra la sección vacía. **No** conectes nada todavía (falta el permiso en Meta; lo hace el controlador con el usuario).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/oauth/meta/callback/route.ts apps/web/src/lib/meta-session.ts "apps/web/src/app/(app)/brands/[id]"
git commit -m "feat(web): conectar cuentas publicitarias de Meta por marca"
```

---

### Task 6: Ligar el anuncio y ver resultados

**Files:**
- Modify: `apps/web/src/lib/planning/schemas.ts`, `form-values.ts`, `queries.ts` (+ sus pruebas si cambian expectativas)
- Modify: `apps/web/src/app/(app)/planning/actions.ts`
- Create: `apps/web/src/app/(app)/planning/meta-actions.ts`, `apps/web/src/app/(app)/planning/ad-results.tsx`
- Modify: `apps/web/src/app/(app)/planning/ad-modal.tsx`, `campaign-modal.tsx`
- Modify: `apps/web/src/app/(app)/calendar/page.tsx`

- [ ] **Step 1: Datos del formulario y validación**

En `apps/web/src/lib/planning/schemas.ts`, en `adSchema` agrega estos campos al objeto:

```ts
    adAccountId: optionalId,
    metaCampaignId: z.union([z.literal(''), z.string().regex(/^\d+$/, 'Campaña de Meta inválida.')]).transform((v) => v || null),
    metaCampaignName: z.string().trim().max(200).transform((v) => v || null),
```

y otro `.refine` al final de la cadena:

```ts
  .refine((v) => !v.metaCampaignId || v.adAccountId, { message: 'Elige la cuenta publicitaria.', path: ['metaCampaignId'] })
```

En `apps/web/src/lib/planning/form-values.ts`:
- `AdForm` gana `adAccountId: string`, `metaCampaignId: string`, `metaCampaignName: string`.
- `newAdForm` los inicia en `''`.
- `adToForm` recibe también `ad_account_id: string | null; meta_campaign_id: string | null; meta_campaign_name: string | null` y los mapea con `?? ''`.

En `apps/web/src/lib/planning/schemas.test.ts` y `form-values.test.ts`, agrega `adAccountId: '', metaCampaignId: '', metaCampaignName: ''` al objeto base del anuncio (y en la prueba de `adToForm`, si existe, los campos de fila con `null`). Agrega a `schemas.test.ts`:

```ts
  it('anuncio ligado a Meta necesita su cuenta publicitaria', () => {
    const base = { id: '', brandId, campaignId: '', name: 'Leads', objective: 'leads', budgetType: 'daily', budget: '300', startsOn: '2026-11-05', endsOn: '', status: 'planned', adsManagerUrl: '', notes: '', checklist: [], adAccountId: '', metaCampaignId: '123', metaCampaignName: 'X' }
    expect(adSchema.safeParse(base).success).toBe(false)
    expect(adSchema.parse({ ...base, adAccountId: brandId })).toMatchObject({ adAccountId: brandId, metaCampaignId: '123', metaCampaignName: 'X' })
  })
```

En `apps/web/src/app/(app)/planning/actions.ts`, el `row` de `saveAd` gana:

```ts
    ad_account_id: v.adAccountId, meta_campaign_id: v.metaCampaignId, meta_campaign_name: v.metaCampaignName,
```

- [ ] **Step 2: Lecturas**

En `apps/web/src/lib/planning/queries.ts`:

1. Agrega al import `import type { InsightTotals } from './results'`.
2. `AD_COLUMNS` agrega `, ad_account_id, meta_campaign_id, meta_campaign_name, insights_synced_at, insights_requested_at, insights_error`, y `AdRow` gana esos campos (`string | null`).
3. Agrega:

```ts
export interface AdAccountOption { id: string; brand_id: string; name: string; currency: string; status: string }

export async function loadAdAccountOptions(): Promise<AdAccountOption[]> {
  const supabase = await createClient()
  const { data } = await supabase.from('ad_accounts').select('id, brand_id, name, currency, status').order('name')
  return data ?? []
}

export interface AdResults {
  currency: string
  totals: InsightTotals | null
  daily: { day: string; spend: number }[]
  syncedAt: string | null
  requestedAt: string | null
  error: string | null
}

const toTotals = (r: { spend: number | string; impressions: number; reach: number; clicks: number; link_clicks: number; leads: number; purchases: number; engagements: number }): InsightTotals => ({
  spend: Number(r.spend), impressions: Number(r.impressions), reach: Number(r.reach), clicks: Number(r.clicks),
  linkClicks: Number(r.link_clicks), leads: Number(r.leads), purchases: Number(r.purchases), engagements: Number(r.engagements),
})

async function loadAdResults(ad: AdRow): Promise<AdResults | null> {
  if (!ad.meta_campaign_id || !ad.ad_account_id) return null
  const supabase = await createClient()
  const [account, totals, daily] = await Promise.all([
    supabase.from('ad_accounts').select('currency').eq('id', ad.ad_account_id).maybeSingle(),
    supabase.from('ad_insights_totals').select('spend, impressions, reach, clicks, link_clicks, leads, purchases, engagements').eq('ad_plan_id', ad.id).maybeSingle(),
    supabase.from('ad_insights_daily').select('day, spend').eq('ad_plan_id', ad.id).order('day'),
  ])
  return {
    currency: account.data?.currency ?? 'MXN',
    totals: totals.data ? toTotals(totals.data) : null,
    daily: (daily.data ?? []).map((d) => ({ day: d.day, spend: Number(d.spend) })),
    syncedAt: ad.insights_synced_at,
    requestedAt: ad.insights_requested_at,
    error: ad.insights_error,
  }
}
```

4. `loadAd` devuelve también `results: await loadAdResults(ad)` (cambia su tipo de retorno a `{ ad: AdRow; checklist: ChecklistRow[]; results: AdResults | null } | null`).
5. En `loadCampaign`, la consulta de anuncios pasa a `select('id, name, starts_on, budget_mxn, budget_type, objective, ad_account_id, ad_insights_totals(spend, impressions, reach, clicks, link_clicks, leads, purchases, engagements), ad_accounts(currency)')`, y cada elemento de `contents.ads` gana `objective` (`AdObjective`), `totals: InsightTotals | null` y `currency: string | null`. Actualiza la interfaz `CampaignContents` en consecuencia. Si la relación anidada devuelve arreglo u objeto según los tipos generados, toma el primer elemento cuando sea arreglo.

- [ ] **Step 3: Acciones de Meta desde el panel**

`apps/web/src/app/(app)/planning/meta-actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { readSecret } from '@programador/db'
import { isMetaTokenError, listCampaigns, type MetaCampaign } from '@programador/publishers'
import { metaClient } from '@/lib/meta'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

/** Campañas reales de una cuenta publicitaria, para ligarlas a un anuncio planeado. */
export async function listMetaCampaigns(adAccountId: string): Promise<{ ok: true; campaigns: MetaCampaign[] } | { ok: false; error: string }> {
  // RLS: solo el equipo ve la cuenta; el secreto se lee con el service role.
  const supabase = await createClient()
  const { data: visible } = await supabase.from('ad_accounts').select('id').eq('id', adAccountId).maybeSingle()
  if (!visible) return { ok: false, error: 'Cuenta publicitaria no encontrada.' }
  const service = createService()
  const { data: account } = await service.from('ad_accounts').select('external_id, status, access_token_secret_id').eq('id', adAccountId).single()
  if (!account || account.status !== 'active') return { ok: false, error: 'Reconecta la cuenta publicitaria desde la marca.' }
  const token = await readSecret(service, account.access_token_secret_id)
  if (!token) return { ok: false, error: 'Reconecta la cuenta publicitaria desde la marca.' }
  try {
    return { ok: true, campaigns: await listCampaigns(metaClient(), token, account.external_id) }
  } catch (err) {
    if (isMetaTokenError(err)) {
      await service.from('ad_accounts').update({ status: 'needs_reconnect', last_error: 'Meta rechazó el acceso.' }).eq('id', adAccountId)
      return { ok: false, error: 'Meta rechazó el acceso. Reconecta la cuenta publicitaria.' }
    }
    return { ok: false, error: 'No se pudieron leer las campañas de Meta.' }
  }
}

/** Pide al worker actualizar los resultados del anuncio en su siguiente vuelta. */
export async function requestInsightsSync(adPlanId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.from('ad_plans').update({ insights_requested_at: new Date().toISOString() }).eq('id', adPlanId)
  if (error) return { error: 'No se pudo pedir la actualización.' }
  revalidatePath('/calendar')
  return {}
}
```

- [ ] **Step 4: Pestaña de resultados**

`apps/web/src/app/(app)/planning/ad-results.tsx`:

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { Button, Card, Notice } from '@/components/ui'
import type { AdBudgetType, AdObjective } from '@/lib/planning/constants'
import type { AdResults } from '@/lib/planning/queries'
import { costPerResult, money, plannedToDate, RESULT_LABEL, resultFor, timeAgo } from '@/lib/planning/results'
import { requestInsightsSync } from './meta-actions'

const n = (v: number) => v.toLocaleString('es-MX')

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="space-y-0.5 p-3">
      <p className="eyebrow">{label}</p>
      <p className="text-stat text-fg">{value}</p>
      {hint && <p className="text-meta text-muted">{hint}</p>}
    </Card>
  )
}

export function AdResultsPanel({ adId, objective, budget, results, nowIso }: {
  adId: string
  objective: AdObjective
  budget: { budgetType: AdBudgetType; budget: number; startsOn: string; endsOn: string | null }
  results: AdResults
  nowIso: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const now = new Date(nowIso)
  const waiting = results.requestedAt !== null && (results.syncedAt === null || results.requestedAt > results.syncedAt)
  const t = results.totals
  const planned = plannedToDate(budget, nowIso.slice(0, 10))
  const pct = planned > 0 && t ? Math.min(100, Math.round((t.spend / planned) * 100)) : 0
  const result = t ? resultFor(objective, t) : 0
  const cpr = t ? costPerResult(t.spend, result) : null
  const maxDay = Math.max(1, ...results.daily.map((d) => d.spend))

  function refresh() {
    setError(null)
    start(async () => {
      const r = await requestInsightsSync(adId)
      if (r.error) setError(r.error)
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-meta text-muted">{waiting ? 'Actualizando… (tarda menos de un minuto)' : timeAgo(results.syncedAt, now)}</span>
        <Button size="sm" className="ml-auto" disabled={pending || waiting} onClick={refresh}><RefreshCw aria-hidden />Actualizar ahora</Button>
      </div>
      {results.error && <Notice>{results.error}</Notice>}
      {error && <Notice>{error}</Notice>}
      {results.currency !== 'MXN' && <Notice tone="active">La cuenta publicitaria usa {results.currency}; el presupuesto planeado está en MXN.</Notice>}
      {!t ? (
        <p className="text-body text-muted">Todavía no hay resultados. {waiting ? '' : 'Usa "Actualizar ahora" o espera la próxima sincronización.'}</p>
      ) : (
        <>
          <Card className="space-y-2 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="eyebrow">Gastado vs. planeado a la fecha</p>
              <p className="font-mono text-meta text-muted">{pct}%</p>
            </div>
            <p className="text-stat text-fg">{money(t.spend, results.currency)} <span className="text-body text-muted">de {money(planned, 'MXN')}</span></p>
            <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full bg-pink" style={{ width: `${pct}%` }} />
            </div>
          </Card>
          <div className="grid gap-2 sm:grid-cols-3">
            <Kpi label={RESULT_LABEL[objective]} value={n(result)} />
            <Kpi label="Costo por resultado" value={cpr === null ? '—' : money(cpr, results.currency)} />
            <Kpi label="Alcance" value={n(t.reach)} />
            <Kpi label="Impresiones" value={n(t.impressions)} />
            <Kpi label="Clics" value={n(t.clicks)} hint={`${n(t.linkClicks)} al enlace`} />
            <Kpi label="Frecuencia" value={t.reach > 0 ? (t.impressions / t.reach).toFixed(2) : '—'} />
          </div>
          {results.daily.length > 0 && (
            <Card className="space-y-2 p-3">
              <p className="eyebrow">Gasto por día</p>
              <div className="flex h-28 items-end gap-0.5" aria-label="Gasto por día">
                {results.daily.map((d) => (
                  <div key={d.day} className="flex-1 rounded-t-[3px] bg-pink/70 hover:bg-pink" style={{ height: `${Math.max(2, (d.spend / maxDay) * 100)}%` }} title={`${d.day}: ${money(d.spend, results.currency)}`} />
                ))}
              </div>
              <div className="flex justify-between font-mono text-meta text-muted">
                <span>{results.daily[0].day}</span>
                <span>{results.daily[results.daily.length - 1].day}</span>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
```

- [ ] **Step 5: Ventana del anuncio**

En `apps/web/src/app/(app)/planning/ad-modal.tsx`:

1. Props nuevas: `adAccounts: AdAccountOption[]` (de `@/lib/planning/queries`), `results: AdResults | null`, `nowIso: string`.
2. `Tab` pasa a `'detalles' | 'resultados' | 'notas' | 'pendientes'`. Las pestañas: `Detalles`, luego `Resultados` solo si `initial.metaCampaignId && results`, luego `Notas` y `Pendientes`.
3. Estado para la lista de campañas:

```tsx
  const [campaignsMeta, setCampaignsMeta] = useState<{ id: string; name: string; status: string }[] | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)
  const [loadingMeta, startMeta] = useTransition()
  const loadMetaCampaigns = (accountId: string) => {
    setCampaignsMeta(null)
    setMetaError(null)
    if (!accountId) return
    startMeta(async () => {
      const r = await listMetaCampaigns(accountId)
      if (r.ok) setCampaignsMeta(r.campaigns)
      else setMetaError(r.error)
    })
  }
```

(importa `listMetaCampaigns` de `./meta-actions`; carga una vez al abrir si `initial.adAccountId` está puesto: `useEffect(() => { if (initial.adAccountId) loadMetaCampaigns(initial.adAccountId) }, [])` con el comentario `// eslint-disable-next-line react-hooks/exhaustive-deps` solo si lint lo pide).

4. Al cambiar la marca, también limpia `adAccountId`, `metaCampaignId` y `metaCampaignName`.
5. En la pestaña Detalles, después de "Objetivo en Meta", agrega:

```tsx
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cuenta publicitaria (opcional)" hint={!adAccounts.some((a) => a.brand_id === v.brandId) && v.brandId ? 'Conecta la cuenta desde la página de la marca.' : undefined}>
                <Select
                  value={v.adAccountId}
                  disabled={!v.brandId}
                  onChange={(e) => {
                    setV((prev) => ({ ...prev, adAccountId: e.target.value, metaCampaignId: '', metaCampaignName: '' }))
                    loadMetaCampaigns(e.target.value)
                  }}
                >
                  <option value="">Sin ligar</option>
                  {adAccounts.filter((a) => a.brand_id === v.brandId).map((a) => (
                    <option key={a.id} value={a.id}>{a.name}{a.status !== 'active' ? ' (reconectar)' : ''}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Campaña en Meta" error={metaError ?? undefined}>
                <Select
                  value={v.metaCampaignId}
                  disabled={!v.adAccountId || loadingMeta}
                  onChange={(e) => {
                    const picked = campaignsMeta?.find((c) => c.id === e.target.value)
                    setV((prev) => ({ ...prev, metaCampaignId: e.target.value, metaCampaignName: picked?.name ?? '' }))
                  }}
                >
                  <option value="">{loadingMeta ? 'Cargando campañas…' : 'Sin ligar'}</option>
                  {v.metaCampaignId && !campaignsMeta?.some((c) => c.id === v.metaCampaignId) && <option value={v.metaCampaignId}>{v.metaCampaignName || v.metaCampaignId}</option>}
                  {campaignsMeta?.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.status.toLowerCase()}</option>)}
                </Select>
              </Field>
            </div>
```

6. La pestaña Resultados:

```tsx
        {tab === 'resultados' && results && (
          <AdResultsPanel
            adId={v.id}
            objective={v.objective}
            budget={{ budgetType: v.budgetType, budget: Number(v.budget) || 0, startsOn: v.startsOn, endsOn: v.endsOn || null }}
            results={results}
            nowIso={nowIso}
          />
        )}
```

- [ ] **Step 6: Ventana de la campaña**

En `apps/web/src/app/(app)/planning/campaign-modal.tsx`:
- Prop nueva `nowIso: string`.
- Pestaña nueva `resultados` (después de "Contenido", solo si `contents` tiene algún anuncio con `totals`).
- Contenido de la pestaña:

```tsx
        {tab === 'resultados' && contents && (() => {
          const withData = contents.ads.filter((a) => a.totals)
          const currencies = [...new Set(withData.map((a) => a.currency ?? 'MXN'))]
          const sameCurrency = currencies.length === 1
          const spent = withData.reduce((s, a) => s + a.totals!.spend, 0)
          const budget = Number(v.budget) || 0
          const pct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0
          return (
            <div className="space-y-4">
              {sameCurrency ? (
                <Card className="space-y-2 p-3">
                  <p className="eyebrow">Gastado en anuncios ligados</p>
                  <p className="text-stat text-fg">{money(spent, currencies[0])}{budget > 0 && <span className="text-body text-muted"> de {money(budget, 'MXN')}</span>}</p>
                  {budget > 0 && (
                    <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                      <div className="h-full bg-pink" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </Card>
              ) : (
                <Notice tone="active">Los anuncios usan monedas distintas; revisa el gasto de cada uno.</Notice>
              )}
              <ul className="space-y-1.5">
                {withData.map((a) => {
                  const result = resultFor(a.objective, a.totals!)
                  const cpr = costPerResult(a.totals!.spend, result)
                  return (
                    <li key={a.id}>
                      <Link href={`${closeHref}&anuncio=${a.id}`} scroll={false} className="grid grid-cols-[1fr_auto] gap-x-3 rounded-ctrl border border-line bg-bg px-3 py-2 text-body hover:border-line-strong sm:grid-cols-[1fr_auto_auto_auto]">
                        <span className="truncate text-fg">{a.name}</span>
                        <span className="font-mono text-fg">{money(a.totals!.spend, a.currency ?? 'MXN')}</span>
                        <span className="text-meta text-muted">{result.toLocaleString('es-MX')} {RESULT_LABEL[a.objective].toLowerCase()}</span>
                        <span className="text-meta text-muted">{cpr === null ? '—' : `${money(cpr, a.currency ?? 'MXN')} c/u`}</span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })()}
```

(Importa `Card`, `Notice` de `@/components/ui` y `costPerResult`, `money`, `RESULT_LABEL`, `resultFor` de `@/lib/planning/results`.)

- [ ] **Step 7: Calendario**

En `apps/web/src/app/(app)/calendar/page.tsx`, en la rama de planeación: carga también `loadAdAccountOptions()` junto con `loadTeam()`/`loadCampaignOptions()`, y:
- `AdModal` recibe `adAccounts`, `results={found?.results ?? null}` y `nowIso={new Date().toISOString()}`.
- `CampaignModal` recibe `nowIso={new Date().toISOString()}`.

- [ ] **Step 8: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: 81 pasan; typecheck limpio; lint sin errores.

- [ ] **Step 9: Commit**

```bash
git add apps/web
git commit -m "feat(web): ligar anuncios a campañas reales de Meta y ver sus resultados"
```

---

### Task 7: Permiso en Meta, prueba real y revisión (controlador con el usuario)

**Files:** solo correcciones puntuales.

- [ ] **Step 1: Pruebas completas**

Run: `pnpm test && pnpm test:db && pnpm typecheck && pnpm --filter @programador/web lint`
Expected:
- web 81, publishers 169 (+1 skipped), worker 75, storage 8.
- db 87.
- typecheck limpio y lint sin errores.

- [ ] **Step 2: Permiso `ads_read` en la app de Meta (lo hace el usuario, guiado)**

En developers.facebook.com → la app → Facebook Login for Business → Configuraciones → la configuración que usa `META_LOGIN_CONFIG_ID`: agregar el permiso **ads_read** y los activos **Cuentas publicitarias**. Guardar. Si la app está en modo desarrollo, el usuario con rol en la app ya tiene acceso estándar.

- [ ] **Step 3: Conexión real (con permiso del usuario)**

1. Reinicia el worker para que cargue el job nuevo.
2. En la marca Freeleads, "Conectar Facebook / Instagram". En "Elige qué conectar" aparecen las cuentas publicitarias; el usuario elige cuáles. Las páginas ya conectadas pueden quedar marcadas de nuevo sin problema.
3. En "Cuentas publicitarias" aparece la cuenta como "Conectada".
4. Crea en Freeleads un anuncio planeado de prueba, elige la cuenta y una campaña real de Meta, y guarda.
5. En la pestaña Resultados, "Actualizar ahora": en menos de un minuto aparecen gasto, alcance y la barra contra el presupuesto.
6. Solo lectura: no se crea, cambia ni pausa nada en Meta.
7. Borra el anuncio de prueba al final.

- [ ] **Step 4: Revisión final y commit**

Revisión final del diff del Plan B con el modelo más capaz; corrige lo importante, corre todas las pruebas y haz commit:

```bash
git add apps packages supabase
git commit -m "fix: ajustes de la prueba real de resultados de Meta"
```
