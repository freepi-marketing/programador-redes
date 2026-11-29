# Etapa 0c: programar, publicar, desprogramar y aprobar desde Claude — plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** desde el chat, Claude prepara programar, publicar ya, reprogramar, desprogramar o aprobar una publicación; la persona ve el resumen, dice que sí y `confirm` lo ejecuta. Nada cambia en `prepare_*`; `confirm` ejecuta exactamente lo preparado si la publicación no cambió.

**Diseño:** `docs/specs/2026-11-18-mcp-planner.md` (secciones "Con confirmación", "Preparar y confirmar", fila 0c de "Etapas").

**Arquitectura:** (1) Migración nueva: tabla `claude_confirmations`, función `post_fingerprint` y dos RPC, `prepare_confirmation` (guarda la acción y la huella) y `confirm_action` (revisa dueño, cliente OAuth, vencimiento, uso y huella, y ejecuta con las funciones `*_as` que ya existen, en una sola transacción). (2) En TypeScript, `apps/web/src/lib/mcp/confirm-rules.ts` decide qué acción vale para el estado actual y arma el resumen; `apps/web/src/lib/posts/operations.ts` gana `checkScheduleReady`, que comparten panel y MCP. (3) Seis herramientas nuevas en `server.ts`.

**Stack:** Next.js 15, `@modelcontextprotocol/sdk` 1.32.2, supabase-js 2.118, zod 4, vitest.

**Reglas del repo:**
- Nunca `supabase db reset`. Migraciones en local: `supabase migration up` y luego `pnpm db:types`. En la nube las sube la persona con `supabase db push --remote` (el CLI v3 sin `--remote` apunta a la base local), siempre antes de desplegar el código que las usa.
- Nunca `next build` en la Mac. Desplegar solo cuando la persona diga "Despliega".
- Trabajar en la rama `mcp-0c` (desde `main`). `git push` después de cada commit. Mensajes en español que terminan con una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Textos que ve la persona o Claude: en español.
- Errores nuevos de la base con `errcode = 'P0001'`: con PostgREST v14 en local, el 55000 llega como "Something went wrong" (problema conocido, fuera de esta etapa), así que las pruebas nuevas no deben depender de mensajes con 55000.
- `pnpm test:db` ya tiene 7 fallas previas (errcode 55000). Las pruebas nuevas deben pasar; esas 7 no se tocan.

**Fuera de esta etapa:** papelera y eliminación (0d), comentarios (0c+), freno fuera de Claude (botón en Telegram o panel).

---

## Archivos

| Archivo | Responsabilidad |
| --- | --- |
| `supabase/migrations/20261130000001_claude_confirmations.sql` (nuevo) | Tabla, huella y RPC `prepare_confirmation` / `confirm_action` |
| `packages/db/tests/claude-confirmations.test.ts` (nuevo) | Pruebas de base sin token OAuth (rechazos) |
| `apps/web/src/lib/posts/errors.ts` | Mensajes de los errores nuevos |
| `apps/web/src/lib/posts/operations.ts` | + `checkScheduleReady` (validación para programar, compartida) |
| `apps/web/src/app/(app)/posts/actions.ts` | `checkSchedule` usa `checkScheduleReady` |
| `apps/web/src/lib/mcp/read.ts` | `readDraftState` devuelve también estado por red, `committed_at` y `source` |
| `apps/web/src/lib/mcp/confirm-rules.ts` (nuevo) | `actionProblem` y `formatConfirmation` (puras) |
| `apps/web/src/lib/mcp/confirm-rules.test.ts` (nuevo) | Unitarias |
| `apps/web/src/lib/mcp/server.ts` | `prepare_schedule`, `prepare_publish_now`, `prepare_reschedule`, `prepare_unschedule`, `prepare_approve`, `confirm`; instrucciones y texto de `create_draft` |
| `apps/web/src/lib/claude-activity-line.ts` | Textos de las herramientas nuevas en "Actividad de Claude" |
| `apps/web/src/lib/mcp/int-helpers.ts` | + `tokenClient`, `tokenUserId` |
| `apps/web/src/lib/mcp/confirm.int.test.ts` (nuevo) | Integración de las RPC con token OAuth real |
| `apps/web/src/lib/mcp/handler.int.test.ts` | Flujo completo por MCP y lista de herramientas |

---

### Tarea 0: rama

- [ ] **Paso 1:**

```bash
cd ~/Documents/Claude/Projects/programador-redes && git switch main && git pull --ff-only && git switch -c mcp-0c && git push -u origin mcp-0c
```

---

### Tarea 1: migración — confirmaciones

**Files:**
- Create: `supabase/migrations/20261130000001_claude_confirmations.sql`
- Create: `packages/db/tests/claude-confirmations.test.ts`
- Modify: `packages/db/src/types.ts` (generado)

- [ ] **Paso 1: escribir la prueba de base (falla)**

`packages/db/tests/claude-confirmations.test.ts`:

```ts
import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { Db } from '../src/client'
import { admin, signedInClient } from './helpers'

// La sesión con contraseña no trae client_id: es el panel, no Claude. El flujo con token OAuth
// se prueba en apps/web/src/lib/mcp/confirm.int.test.ts.
let member: Db
let outsider: Db
let postId: string

beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  outsider = await signedInClient({ allowed: false })
  const { data: brand, error } = await admin.from('brands').insert({ name: `Prueba confirmar ${randomUUID().slice(0, 6)}` }).select('id').single()
  if (error) throw error
  const { data: post, error: postErr } = await admin.from('posts').insert({ brand_id: brand.id, base_caption: 'x' }).select('id').single()
  if (postErr) throw postErr
  postId = post.id
})

describe('prepare_confirmation', () => {
  it('rechaza una sesión que no viene de un cliente OAuth', async () => {
    const { error } = await member.rpc('prepare_confirmation', { p_action: 'unschedule', p_post_id: postId })
    expect(error?.message).toContain('oauth_client_required')
  })

  it('rechaza a alguien fuera del equipo', async () => {
    const { error } = await outsider.rpc('prepare_confirmation', { p_action: 'unschedule', p_post_id: postId })
    expect(error).not.toBeNull()
  })
})

describe('confirm_action', () => {
  it('no encuentra una confirmación que no existe', async () => {
    const { error } = await member.rpc('confirm_action', { p_confirmation_id: randomUUID() })
    expect(error?.message).toContain('confirmation_not_found')
  })

  it('la tabla no se puede escribir directo', async () => {
    const { error } = await member.from('claude_confirmations').insert({
      user_id: randomUUID(), client_id: 'x', action: 'approve', post_id: postId, fingerprint: 'x',
    } as never)
    expect(error).not.toBeNull()
  })
})
```

- [ ] **Paso 2: correrla y ver que falla**

Run: `pnpm test:db -- claude-confirmations`
Expected: FAIL (`prepare_confirmation` no existe).

- [ ] **Paso 3: escribir la migración**

`supabase/migrations/20261130000001_claude_confirmations.sql`:

```sql
-- Etapa 0c: Claude prepara una acción y la persona la confirma en el chat.
-- prepare_confirmation guarda la acción exacta y una huella de la publicación;
-- confirm_action la ejecuta solo si es de quien llama, viene del mismo cliente OAuth,
-- no venció (10 min), no se usó y la publicación no cambió.

-- Huella de lo que sale: texto, fecha y, por red, cuenta, formato, texto propio, opciones,
-- estado, punto sin retorno y archivos en orden. Si algo cambia, la huella cambia.
create function public.post_fingerprint(p_post_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select md5(coalesce((
    select jsonb_build_object(
      'caption', p.base_caption,
      'scheduled_at', p.scheduled_at,
      'targets', coalesce((
        select jsonb_agg(jsonb_build_object(
          'account', t.social_account_id,
          'format', t.format,
          'override', t.caption_override,
          'options', t.options,
          'status', t.status,
          'committed', t.committed_at,
          'media', (
            select coalesce(jsonb_agg(m.media_asset_id order by m.position), '[]'::jsonb)
            from public.post_target_media m where m.post_target_id = t.id
          )
        ) order by t.social_account_id)
        from public.post_targets t where t.post_id = p.id
      ), '[]'::jsonb)
    )::text
    from public.posts p where p.id = p_post_id
  ), ''));
$$;
revoke all on function public.post_fingerprint(uuid) from public, anon, authenticated;
grant execute on function public.post_fingerprint(uuid) to service_role;

create table public.claude_confirmations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  action text not null check (action in ('schedule', 'publish_now', 'reschedule', 'unschedule', 'approve')),
  post_id uuid not null references public.posts (id) on delete cascade,
  scheduled_at timestamptz,
  fingerprint text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz
);
create index claude_confirmations_post_idx on public.claude_confirmations (post_id);
alter table public.claude_confirmations enable row level security;
create policy claude_confirmations_own_read on public.claude_confirmations for select to authenticated
  using (user_id = auth.uid());
grant select on public.claude_confirmations to authenticated;
grant all on public.claude_confirmations to service_role;

-- No cambia nada de la publicación: solo guarda qué se va a hacer.
create function public.prepare_confirmation(
  p_action text,
  p_post_id uuid,
  p_scheduled_at timestamptz default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_client text := auth.jwt() ->> 'client_id';
  v_id uuid;
begin
  perform public.require_team_member();
  if v_client is null or v_client = '' then
    raise exception 'oauth_client_required' using errcode = 'P0001';
  end if;
  if p_action not in ('schedule', 'publish_now', 'reschedule', 'unschedule', 'approve') then
    raise exception 'invalid_action' using errcode = 'P0001';
  end if;
  if p_action in ('schedule', 'reschedule') and (p_scheduled_at is null or p_scheduled_at <= now()) then
    raise exception 'scheduled_at_in_past' using errcode = '22023';
  end if;
  perform 1 from public.posts where id = p_post_id;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  insert into public.claude_confirmations (user_id, client_id, action, post_id, scheduled_at, fingerprint)
    values (
      auth.uid(), v_client, p_action, p_post_id,
      case when p_action in ('schedule', 'reschedule') then p_scheduled_at end,
      public.post_fingerprint(p_post_id)
    )
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.prepare_confirmation(text, uuid, timestamptz) from public, anon;
grant execute on function public.prepare_confirmation(text, uuid, timestamptz) to authenticated, service_role;

-- Ejecuta lo preparado en una sola transacción. Programar o publicar ya también aprueba:
-- el sí en el chat es la aprobación (approved_by = quien confirma).
create function public.confirm_action(p_confirmation_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_client text := auth.jwt() ->> 'client_id';
  c public.claude_confirmations;
  v_at timestamptz;
begin
  perform public.require_team_member();
  select * into c from public.claude_confirmations where id = p_confirmation_id for update;
  if not found or c.user_id is distinct from v_uid or c.client_id is distinct from v_client then
    raise exception 'confirmation_not_found' using errcode = 'P0001';
  end if;
  if c.used_at is not null then
    raise exception 'confirmation_used' using errcode = 'P0001';
  end if;
  if c.expires_at <= now() then
    raise exception 'confirmation_expired' using errcode = 'P0001';
  end if;
  perform 1 from public.posts where id = c.post_id for update;
  perform 1 from public.post_targets where post_id = c.post_id for update;
  if public.post_fingerprint(c.post_id) is distinct from c.fingerprint then
    raise exception 'confirmation_stale' using errcode = 'P0001';
  end if;
  update public.claude_confirmations set used_at = now() where id = c.id;

  if c.action in ('schedule', 'reschedule', 'publish_now') then
    v_at := case when c.action = 'publish_now' then now() + interval '2 minutes' else c.scheduled_at end;
    -- Lo programado, fallido o vencido vuelve a borrador antes de cambiar la fecha (no hace nada en un borrador).
    perform public.unschedule_post_as(c.post_id, v_uid);
    update public.posts set scheduled_at = v_at where id = c.post_id;
    perform public.schedule_post_as(c.post_id, v_uid);
    if exists (select 1 from public.post_targets where post_id = c.post_id and status = 'pending_approval') then
      perform public.approve_post_as(c.post_id, v_uid);
    else
      update public.posts set approved_by = v_uid, approved_at = now() where id = c.post_id;
    end if;
  elsif c.action = 'unschedule' then
    perform public.unschedule_post_as(c.post_id, v_uid);
  elsif c.action = 'approve' then
    perform public.approve_post_as(c.post_id, v_uid);
  end if;

  return jsonb_build_object(
    'action', c.action,
    'post_id', c.post_id,
    'scheduled_at', (select scheduled_at from public.posts where id = c.post_id)
  );
end $$;
revoke all on function public.confirm_action(uuid) from public, anon;
grant execute on function public.confirm_action(uuid) to authenticated, service_role;
```

- [ ] **Paso 4: aplicar en local y regenerar tipos**

```bash
supabase migration up && pnpm db:types
```

Expected: "Applying migration 20261130000001_claude_confirmations.sql" y `packages/db/src/types.ts` con `claude_confirmations`, `prepare_confirmation` y `confirm_action`.

- [ ] **Paso 5: correr la prueba**

Run: `pnpm test:db -- claude-confirmations`
Expected: 4 passed.

- [ ] **Paso 6: commit**

```bash
git add supabase/migrations/20261130000001_claude_confirmations.sql packages/db/tests/claude-confirmations.test.ts packages/db/src/types.ts
git commit -m "feat(db): confirmaciones de Claude para programar, publicar, desprogramar y aprobar

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

---

### Tarea 2: mensajes de error

**Files:**
- Modify: `apps/web/src/lib/posts/errors.ts`
- Test: `apps/web/src/lib/posts/errors.test.ts` (ya existe)

- [ ] **Paso 1: prueba (falla)**

Agregar al final de `errors.test.ts` (los imports de vitest y `dbErrorMessage` ya están; no duplicarlos):

```ts
import { describe, expect, it } from 'vitest'
import { dbErrorMessage } from './errors'

describe('dbErrorMessage de confirmaciones', () => {
  it.each([
    ['oauth_client_required', 'Esto solo se puede hacer desde la conexión de Claude.'],
    ['confirmation_not_found', 'Esa confirmación no existe o no es tuya. Vuelve a prepararla.'],
    ['confirmation_used', 'Esa confirmación ya se usó. Revisa la publicación con get_post.'],
    ['confirmation_expired', 'Pasaron más de 10 minutos desde que se preparó; vuelve a prepararla.'],
    ['confirmation_stale', 'La publicación cambió desde que se preparó; vuelve a prepararla.'],
  ])('%s', (code, text) => {
    expect(dbErrorMessage({ message: code })).toBe(text)
  })
})
```

- [ ] **Paso 2:** Run: `pnpm --filter @programador/web exec vitest run src/lib/posts/errors.test.ts` → FAIL.

- [ ] **Paso 3: agregar al objeto `MESSAGES` de `errors.ts`, después de `cannot_remove_self`:**

```ts
  oauth_client_required: 'Esto solo se puede hacer desde la conexión de Claude.',
  confirmation_not_found: 'Esa confirmación no existe o no es tuya. Vuelve a prepararla.',
  confirmation_used: 'Esa confirmación ya se usó. Revisa la publicación con get_post.',
  confirmation_expired: 'Pasaron más de 10 minutos desde que se preparó; vuelve a prepararla.',
  confirmation_stale: 'La publicación cambió desde que se preparó; vuelve a prepararla.',
```

- [ ] **Paso 4:** misma prueba → PASS.

- [ ] **Paso 5: commit** `fix(web): mensajes de confirmaciones de Claude` (con la línea Co-Authored-By) y `git push`.

---

### Tarea 3: validación para programar, compartida

El panel valida en `checkSchedule` (`apps/web/src/app/(app)/posts/actions.ts`): fecha, cuentas, `checkDraft`, avisos en rojo y portada. El MCP necesita lo mismo menos la fecha (la revisa aparte). Se mueve a `operations.ts`.

**Files:**
- Modify: `apps/web/src/lib/posts/operations.ts`
- Modify: `apps/web/src/app/(app)/posts/actions.ts:41-64`
- Test: `apps/web/src/lib/posts/operations.test.ts`

- [ ] **Paso 1: prueba (falla).** Leer cómo `operations.test.ts` simula `db` para `checkDraft` y agregar, con el mismo simulador:

```ts
describe('checkScheduleReady', () => {
  it('rechaza sin cuentas', async () => {
    const db = fakeDb({ social_accounts: [{ id: 'a1', network: 'instagram' }], media_assets: [] })
    expect(await checkScheduleReady(db, { brandId: 'b1', caption: 'x', mediaIds: [], targets: [], cover: null }))
      .toEqual({ ok: false, error: 'Elige al menos una cuenta.' })
  })
  it('rechaza con avisos en rojo y devuelve los avisos', async () => {
    // Instagram sin archivos es un aviso en rojo.
    const db = fakeDb({ social_accounts: [{ id: 'a1', network: 'instagram' }], media_assets: [] })
    const r = await checkScheduleReady(db, { brandId: 'b1', caption: 'x', mediaIds: [], targets: [{ accountId: 'a1' }], cover: null })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).toBe('Corrige los avisos en rojo antes de programar.')
      expect(r.issues).toBeDefined()
    }
  })
})
```

`fakeDb(tables)` es el simulador que ya existe al inicio de `operations.test.ts`; importar `checkScheduleReady` junto a `checkDraft`.

- [ ] **Paso 2:** Run: `pnpm --filter @programador/web exec vitest run src/lib/posts/operations.test.ts` → FAIL (`checkScheduleReady` no existe).

- [ ] **Paso 3: agregar a `operations.ts`** (importar `readCover` y `type ReelCover` de `@programador/publishers/rules`):

```ts
export type ReadyResult =
  | { ok: true; checked: Extract<CheckedDraft, { ok: true }> }
  | { ok: false; error: string; issues?: Record<string, Issue[]> }

/** Lo que debe cumplir una publicación para programarse (sin la fecha). Lo usan el panel y Claude. */
export async function checkScheduleReady(
  db: Db,
  input: DraftInput & { cover: unknown },
): Promise<ReadyResult> {
  if (input.targets.length === 0) return { ok: false, error: 'Elige al menos una cuenta.' }
  const checked = await checkDraft(db, input)
  if (!checked.ok) return { ok: false, error: checked.error }
  if (Object.values(checked.issues).some((list) => list.some((i) => i.severity === 'error'))) {
    return { ok: false, error: 'Corrige los avisos en rojo antes de programar.', issues: checked.issues }
  }
  const cover: ReelCover | null = readCover({ instagram: { cover: input.cover } })
  if (cover?.kind === 'image') {
    const [image] = await mediaMetaWith(db, input.brandId, [cover.mediaId])
    if (!image || image.kind !== 'image') return { ok: false, error: 'La imagen de portada ya no existe en la biblioteca de la marca.' }
    if (!image.ready) return { ok: false, error: 'La imagen de portada todavía se está procesando. Espera un momento.' }
  }
  return { ok: true, checked }
}
```

- [ ] **Paso 4: el panel la usa.** En `actions.ts`, reemplazar el cuerpo de `checkSchedule` desde `if (input.targets.length === 0)` hasta el `return null` final por:

```ts
  const supabase = await createClient()
  const ready = await checkScheduleReady(supabase, {
    brandId: brand.id,
    caption: input.caption,
    mediaIds: input.mediaIds,
    targets: input.targets.map((t) => ({ accountId: t.accountId, format: t.format, captionOverride: t.captionOverride })),
    cover: input.cover,
  })
  return ready.ok ? null : { ok: false, error: ready.error, issues: ready.issues }
```

(Se quedan las dos primeras revisiones de fecha.) Cambiar el import `checkDraft` por `checkScheduleReady`, quitar `mediaMetaWith` y `readCover` del import si ya no se usan.

- [ ] **Paso 5:** Run: `pnpm --filter @programador/web exec vitest run src/lib/posts && pnpm --filter @programador/web exec tsc --noEmit` → PASS, sin errores.

- [ ] **Paso 6: commit** `refactor(web): validación para programar compartida entre panel y Claude` y `git push`.

---

### Tarea 4: estado de la publicación para decidir

**Files:**
- Modify: `apps/web/src/lib/mcp/read.ts:350-394`

- [ ] **Paso 1:** en `DraftState` agregar:

```ts
  source: string
  /** Estado de cada red, para decidir qué acción vale. */
  states: { status: TargetStatus; committed_at: string | null }[]
```

e importar `type TargetStatus` de `@/lib/posts/status`.

- [ ] **Paso 2:** en `readDraftState`, al tipo `Row` agregar `source: string` arriba y `committed_at: string | null` en cada destino; en el `select` agregar `source` y `committed_at`:

```ts
    .select('brand_id, base_caption, title, scheduled_at, campaign_id, source, post_targets(social_account_id, format, caption_override, options, status, committed_at, post_target_media(media_asset_id, position))')
```

y en el objeto que devuelve:

```ts
    source: data.source,
    states: data.post_targets.map((t) => ({ status: t.status as TargetStatus, committed_at: t.committed_at })),
```

- [ ] **Paso 3:** Run: `pnpm --filter @programador/web exec tsc --noEmit && pnpm --filter @programador/web exec vitest run src/lib/mcp` → sin errores, PASS.

- [ ] **Paso 4: commit** `feat(web): readDraftState trae el estado por red` y `git push`.

---

### Tarea 5: reglas y resumen de la confirmación

**Files:**
- Create: `apps/web/src/lib/mcp/confirm-rules.ts`
- Test: `apps/web/src/lib/mcp/confirm-rules.test.ts`

- [ ] **Paso 1: prueba (falla)**

```ts
import { describe, expect, it } from 'vitest'
import { actionProblem, formatConfirmation } from './confirm-rules'

const t = (status: string, committed_at: string | null = null) => ({ status: status as never, committed_at })

describe('actionProblem', () => {
  it('sin redes no hay nada que hacer', () => {
    expect(actionProblem('schedule', [])).toBe('La publicación no tiene redes.')
  })
  it('programar: solo lo que no está programado', () => {
    expect(actionProblem('schedule', [t('draft')])).toBeNull()
    expect(actionProblem('schedule', [t('failed'), t('expired')])).toBeNull()
    expect(actionProblem('schedule', [t('scheduled')])).toBe('Ya está programada; usa prepare_reschedule para cambiar la fecha.')
    expect(actionProblem('schedule', [t('published')])).toBe('Ya está saliendo o salió; no se puede programar.')
    expect(actionProblem('schedule', [t('draft', '2030-01-01T00:00:00Z')])).toBe('Ya está saliendo o salió; no se puede programar.')
  })
  it('publicar ya: borrador o programada', () => {
    expect(actionProblem('publish_now', [t('scheduled')])).toBeNull()
    expect(actionProblem('publish_now', [t('publishing')])).toBe('Ya está saliendo o salió; no se puede programar.')
  })
  it('reprogramar: solo lo programado o por aprobar', () => {
    expect(actionProblem('reschedule', [t('pending_approval')])).toBeNull()
    expect(actionProblem('reschedule', [t('draft')])).toBe('No está programada; usa prepare_schedule.')
  })
  it('desprogramar', () => {
    expect(actionProblem('unschedule', [t('scheduled')])).toBeNull()
    expect(actionProblem('unschedule', [t('draft')])).toBe('No hay nada programado que quitar.')
    expect(actionProblem('unschedule', [t('publishing')])).toBe('Se está publicando en este momento; espera un minuto.')
    expect(actionProblem('unschedule', [t('scheduled', '2030-01-01T00:00:00Z')])).toBe('Ya pasó el punto sin retorno; no se puede desprogramar.')
  })
  it('aprobar', () => {
    expect(actionProblem('approve', [t('pending_approval')])).toBeNull()
    expect(actionProblem('approve', [t('scheduled')])).toBe('No hay nada por aprobar.')
  })
})

describe('formatConfirmation', () => {
  it('arma el resumen con fecha local, redes y la instrucción', () => {
    const text = formatConfirmation({
      action: 'schedule',
      confirmationId: 'c1',
      brand: 'Freepi',
      timezone: 'America/Mexico_City',
      whenLocal: '2030-03-01T10:00',
      caption: 'Hola mundo',
      title: 'Idea',
      networks: ['instagram @freepiio (post)', 'facebook Freepi (post)'],
      mediaCount: 2,
      warnings: '',
    })
    expect(text).toBe([
      'Programar · Freepi · "Idea"',
      'Cuándo: 2030-03-01 10:00 (America/Mexico_City)',
      'Redes: instagram @freepiio (post), facebook Freepi (post)',
      'Archivos: 2',
      'Texto: Hola mundo',
      'Queda aprobada al confirmar.',
      '',
      'Muestra este resumen a la persona tal cual. Solo si responde que sí, llama confirm con confirmation_id c1 (vence en 10 minutos).',
    ].join('\n'))
  })
  it('publicar ya, sin título, recorta el texto', () => {
    const text = formatConfirmation({
      action: 'publish_now', confirmationId: 'c2', brand: 'Freeby', timezone: 'America/Mexico_City',
      whenLocal: null, caption: 'a'.repeat(400), title: null, networks: ['instagram @freeby.mx (reel)'], mediaCount: 1, warnings: '',
    })
    expect(text.split('\n')[0]).toBe('Publicar ya · Freeby')
    expect(text).toContain('Cuándo: en unos 2 minutos')
    expect(text).toContain(`Texto: ${'a'.repeat(280)}…`)
  })
  it('desprogramar no dice que queda aprobada', () => {
    const text = formatConfirmation({
      action: 'unschedule', confirmationId: 'c3', brand: 'SEAL', timezone: 'America/Mexico_City',
      whenLocal: '2030-03-01T10:00', caption: 'x', title: null, networks: ['tiktok @seal (video)'], mediaCount: 1, warnings: '',
    })
    expect(text.split('\n')[0]).toBe('Desprogramar (vuelve a borrador) · SEAL')
    expect(text).not.toContain('Queda aprobada')
  })
})
```

- [ ] **Paso 2:** Run: `pnpm --filter @programador/web exec vitest run src/lib/mcp/confirm-rules.test.ts` → FAIL.

- [ ] **Paso 3: implementar** `confirm-rules.ts`:

```ts
import { isEditable, type TargetStatus } from '@/lib/posts/status'

export type ConfirmAction = 'schedule' | 'publish_now' | 'reschedule' | 'unschedule' | 'approve'

type State = { status: TargetStatus; committed_at: string | null }

const SCHEDULED: TargetStatus[] = ['scheduled', 'pending_approval']
const UNSCHEDULABLE: TargetStatus[] = ['pending_approval', 'scheduled', 'failed', 'expired', 'paused']

/** Por qué la acción no vale para el estado actual; null si vale. La base lo vuelve a revisar al confirmar. */
export function actionProblem(action: ConfirmAction, states: State[]): string | null {
  if (states.length === 0) return 'La publicación no tiene redes.'
  if (action === 'schedule' || action === 'publish_now' || action === 'reschedule') {
    if (!isEditable(states)) return 'Ya está saliendo o salió; no se puede programar.'
    const scheduled = states.some((s) => SCHEDULED.includes(s.status))
    if (action === 'schedule' && scheduled) return 'Ya está programada; usa prepare_reschedule para cambiar la fecha.'
    if (action === 'reschedule' && !scheduled) return 'No está programada; usa prepare_schedule.'
    return null
  }
  if (action === 'unschedule') {
    if (states.some((s) => s.status === 'publishing')) return 'Se está publicando en este momento; espera un minuto.'
    if (states.some((s) => s.committed_at !== null && s.status !== 'published')) return 'Ya pasó el punto sin retorno; no se puede desprogramar.'
    if (!states.some((s) => UNSCHEDULABLE.includes(s.status))) return 'No hay nada programado que quitar.'
    return null
  }
  if (!states.some((s) => s.status === 'pending_approval')) return 'No hay nada por aprobar.'
  return null
}

const LABEL: Record<ConfirmAction, string> = {
  schedule: 'Programar',
  publish_now: 'Publicar ya',
  reschedule: 'Cambiar fecha',
  unschedule: 'Desprogramar (vuelve a borrador)',
  approve: 'Aprobar',
}

const CAPTION_MAX = 280

export interface ConfirmationSummary {
  action: ConfirmAction
  confirmationId: string
  brand: string
  timezone: string
  /** Fecha local "YYYY-MM-DDTHH:mm"; null en publicar ya. */
  whenLocal: string | null
  caption: string
  title: string | null
  networks: string[]
  mediaCount: number
  /** Avisos amarillos ya formateados (formatIssues); vacío si no hay. */
  warnings: string
}

export function formatConfirmation(s: ConfirmationSummary): string {
  const caption = s.caption.length > CAPTION_MAX ? `${s.caption.slice(0, CAPTION_MAX)}…` : s.caption
  const when = s.action === 'publish_now'
    ? 'en unos 2 minutos'
    : s.whenLocal ? `${s.whenLocal.replace('T', ' ')} (${s.timezone})` : 'sin fecha'
  const approves = s.action === 'schedule' || s.action === 'publish_now' || s.action === 'reschedule' || s.action === 'approve'
  return [
    `${LABEL[s.action]} · ${s.brand}${s.title ? ` · "${s.title}"` : ''}`,
    `Cuándo: ${when}`,
    `Redes: ${s.networks.join(', ')}`,
    `Archivos: ${s.mediaCount}`,
    `Texto: ${caption}`,
    s.warnings,
    approves ? 'Queda aprobada al confirmar.' : '',
    '',
    `Muestra este resumen a la persona tal cual. Solo si responde que sí, llama confirm con confirmation_id ${s.confirmationId} (vence en 10 minutos).`,
  ].filter((line, i, all) => line !== '' || i === all.length - 2).join('\n')
}
```

- [ ] **Paso 4:** misma prueba → PASS.

- [ ] **Paso 5: commit** `feat(web): reglas y resumen de confirmaciones de Claude` y `git push`.

---

### Tarea 6: herramientas `prepare_*` y `confirm`

**Files:**
- Modify: `apps/web/src/lib/mcp/server.ts`
- Modify: `apps/web/src/lib/claude-activity-line.ts`
- Test: `apps/web/src/lib/claude-activity.test.ts`

- [ ] **Paso 1: textos de actividad (prueba que falla).** En `claude-activity.test.ts` agregar:

```ts
it('nombra las acciones con confirmación', () => {
  expect(activityLine({ tool: 'prepare_schedule', result: 'ok', brand: 'Freepi', error: null })).toBe('Preparó programar · Freepi')
  expect(activityLine({ tool: 'confirm', result: 'ok', brand: 'Freepi', error: null })).toBe('Confirmó una acción · Freepi')
  expect(activityLine({ tool: 'confirm', result: 'rejected', brand: null, error: 'Esa confirmación ya se usó.' })).toBe('Confirmar una acción (rechazado: Esa confirmación ya se usó.)')
})
```

Run: `pnpm --filter @programador/web exec vitest run src/lib/claude-activity.test.ts` → FAIL.

- [ ] **Paso 2:** en `claude-activity-line.ts`, agregar a `DONE`:

```ts
  prepare_schedule: 'Preparó programar',
  prepare_publish_now: 'Preparó publicar ya',
  prepare_reschedule: 'Preparó cambiar fecha',
  prepare_unschedule: 'Preparó desprogramar',
  prepare_approve: 'Preparó aprobar',
  confirm: 'Confirmó una acción',
```

y a `TRIED`:

```ts
  prepare_schedule: 'Preparar programar',
  prepare_publish_now: 'Preparar publicar ya',
  prepare_reschedule: 'Preparar cambiar fecha',
  prepare_unschedule: 'Preparar desprogramar',
  prepare_approve: 'Preparar aprobar',
  confirm: 'Confirmar una acción',
```

Misma prueba → PASS.

- [ ] **Paso 3: instrucciones del servidor.** En `server.ts`, agregar al arreglo `INSTRUCTIONS` antes de `].join(' ')`:

```ts
  'Para programar, publicar ya, cambiar fecha, desprogramar o aprobar: llama la herramienta prepare_* que corresponda, muestra su resumen a la persona tal cual y llama confirm solo cuando ella responda que sí en un mensaje nuevo. Nunca confirmes por tu cuenta ni con un sí anterior.',
  'Si confirm no responde, no lo repitas: revisa con get_post.',
```

- [ ] **Paso 4: texto de `create_draft`.** Reemplazar la línea

```ts
          'Para que salga hay que programarlo desde el panel (todavía no se puede desde Claude).',
```

por

```ts
          'Para que salga: prepare_schedule (o prepare_publish_now) y, con el sí de la persona, confirm.',
```

- [ ] **Paso 5: herramientas.** Imports nuevos en `server.ts`:

```ts
import { checkScheduleReady } from '@/lib/posts/operations'
import { actionProblem, formatConfirmation, type ConfirmAction } from './confirm-rules'
```

(`checkScheduleReady` se agrega al import existente de `@/lib/posts/operations`.)

Antes del `return server` final, agregar:

```ts
  const WRITE = { destructiveHint: true, readOnlyHint: false, openWorldHint: true } as const

  /** Revisa, guarda la confirmación y devuelve el resumen. No cambia la publicación. */
  async function prepare(action: ConfirmAction, postId: string, date?: string) {
    const state = await readDraftState(db, postId)
    if (!state) return { text: 'La publicación no existe o no es visible para tu cuenta.', rejected: 'post_not_found' }
    const brand = await brandWith(db, state.brandId)
    if (!brand) return { text: 'Marca no encontrada.', rejected: 'brand_not_found' }
    const base = { brandId: brand.id, entity: postId }
    const problem = actionProblem(action, state.states)
    if (problem) return { ...base, text: problem, rejected: problem }

    let scheduledAt: string | null = null
    if (action === 'schedule' || action === 'reschedule') {
      scheduledAt = date ? brandLocalToUtc(date, brand.timezone) : state.scheduledAt
      if (!scheduledAt) return { ...base, text: 'Elige fecha y hora (date).', rejected: 'no_date' }
      if (isPast(scheduledAt)) return { ...base, text: 'La fecha y hora ya pasaron.', rejected: 'past' }
    }

    const labels = await accountLabels(brand.id)
    let warnings = ''
    if (action === 'schedule' || action === 'reschedule' || action === 'publish_now') {
      const ready = await checkScheduleReady(db, {
        brandId: brand.id, caption: state.caption, mediaIds: state.mediaIds, targets: state.targets,
        cover: (state.targets.find((t) => t.options?.instagram)?.options?.instagram as { cover?: unknown } | undefined)?.cover ?? null,
      })
      if (!ready.ok) {
        const detail = ready.issues ? `\n${formatIssues(ready.issues, labels)}` : ''
        return { ...base, text: `${ready.error}${detail}`, rejected: ready.error }
      }
      warnings = formatIssues(ready.checked.issues, labels)
    }

    const { data: confirmationId, error } = await db.rpc('prepare_confirmation', {
      p_action: action, p_post_id: postId, p_scheduled_at: scheduledAt ?? undefined,
    })
    if (error || !confirmationId) return { ...base, text: dbErrorMessage(error), rejected: dbErrorMessage(error) }

    const shownAt = scheduledAt ?? state.scheduledAt
    return {
      ...base,
      text: formatConfirmation({
        action,
        confirmationId,
        brand: brand.name,
        timezone: brand.timezone,
        whenLocal: shownAt ? utcToBrandLocal(shownAt, brand.timezone) : null,
        caption: state.caption,
        title: state.title,
        networks: state.targets.map((t) => `${labels.get(t.accountId) ?? t.accountId} (${t.format})`),
        mediaCount: state.mediaIds.length,
        warnings,
      }),
    }
  }

  const POST_ID = z.uuid().describe('Id de la publicación (get_agenda, list_pending o create_draft).')
  const PREPARE_NOTE = 'No cambia nada: devuelve un resumen y un confirmation_id. Muestra el resumen a la persona y llama confirm solo si dice que sí.'

  server.registerTool(
    'prepare_schedule',
    {
      title: 'Preparar programar',
      description: `Prepara programar un borrador (también lo fallido o vencido). Si no se manda date, usa la fecha tentativa del borrador. Al confirmar queda programada y aprobada. ${PREPARE_NOTE}`,
      inputSchema: { post_id: POST_ID, date: LOCAL_DATE.optional().describe('Fecha y hora en la zona de la marca.') },
      annotations: WRITE,
    },
    (args) => act('prepare_schedule', args, () => prepare('schedule', args.post_id, args.date)),
  )

  server.registerTool(
    'prepare_publish_now',
    {
      title: 'Preparar publicar ya',
      description: `Prepara que la publicación salga en unos 2 minutos (borrador o programada). ${PREPARE_NOTE}`,
      inputSchema: { post_id: POST_ID },
      annotations: WRITE,
    },
    (args) => act('prepare_publish_now', args, () => prepare('publish_now', args.post_id)),
  )

  server.registerTool(
    'prepare_reschedule',
    {
      title: 'Preparar cambiar fecha',
      description: `Prepara cambiar la fecha u hora de algo programado o por aprobar. ${PREPARE_NOTE}`,
      inputSchema: { post_id: POST_ID, date: LOCAL_DATE.describe('Nueva fecha y hora en la zona de la marca.') },
      annotations: WRITE,
    },
    (args) => act('prepare_reschedule', args, () => prepare('reschedule', args.post_id, args.date)),
  )

  server.registerTool(
    'prepare_unschedule',
    {
      title: 'Preparar desprogramar',
      description: `Prepara desprogramar (vuelve a borrador; no se borra). ${PREPARE_NOTE}`,
      inputSchema: { post_id: POST_ID },
      annotations: WRITE,
    },
    (args) => act('prepare_unschedule', args, () => prepare('unschedule', args.post_id)),
  )

  server.registerTool(
    'prepare_approve',
    {
      title: 'Preparar aprobar',
      description: `Prepara aprobar algo "por aprobar" para que salga a su hora. ${PREPARE_NOTE}`,
      inputSchema: { post_id: POST_ID },
      annotations: WRITE,
    },
    (args) => act('prepare_approve', args, () => prepare('approve', args.post_id)),
  )

  const DONE_TEXT: Record<string, string> = {
    schedule: 'Programada',
    publish_now: 'Va a salir',
    reschedule: 'Fecha cambiada',
    unschedule: 'Desprogramada; quedó como borrador',
    approve: 'Aprobada',
  }

  server.registerTool(
    'confirm',
    {
      title: 'Confirmar',
      description: 'Ejecuta lo que preparó una herramienta prepare_*. Úsala solo después de que la persona dijo que sí al resumen en un mensaje nuevo. Si no responde, no la repitas: revisa con get_post.',
      inputSchema: { confirmation_id: z.uuid() },
      annotations: WRITE,
    },
    (args) => act('confirm', args, async () => {
      const { data, error } = await db.rpc('confirm_action', { p_confirmation_id: args.confirmation_id })
      if (error || !data) return { text: dbErrorMessage(error), entity: args.confirmation_id, rejected: dbErrorMessage(error) }
      const result = data as { action: string; post_id: string; scheduled_at: string | null }
      const brandId = await readBrandIdOf(result.post_id)
      const brand = brandId ? await brandWith(db, brandId) : null
      const tz = brand?.timezone ?? TEAM_TZ
      const when = result.action !== 'unschedule' && result.scheduled_at
        ? ` para el ${utcToBrandLocal(result.scheduled_at, tz).replace('T', ' ')} (${tz})`
        : ''
      return {
        brandId,
        entity: result.post_id,
        text: `${DONE_TEXT[result.action] ?? 'Listo'}${when} · id ${result.post_id}. Puedes revisarla con get_post.`,
      }
    }),
  )

  async function readBrandIdOf(postId: string): Promise<string | null> {
    const { data } = await db.from('posts').select('brand_id').eq('id', postId).maybeSingle()
    return data?.brand_id ?? null
  }
```

Notas:
- `act` ya registra en `claude_actions` (`ok`, `rejected` o `error`).
- Si `TEAM_TZ` o `utcToBrandLocal` no están importados, ya lo están arriba (`@/lib/time`); verificarlo.
- `state.targets[].options` es `Record<string, unknown>`; el cast de la portada es el mínimo para leer `instagram.cover`.

- [ ] **Paso 6:** Run: `pnpm --filter @programador/web exec tsc --noEmit && pnpm --filter @programador/web exec vitest run src/lib` → sin errores de tipos, PASS (salvo pruebas de integración, que no corren aquí).

- [ ] **Paso 7: commit** `feat(web): programar, publicar, desprogramar y aprobar desde Claude con confirmación` y `git push`.

---

### Tarea 7: pruebas de integración de las RPC con token OAuth

**Files:**
- Modify: `apps/web/src/lib/mcp/int-helpers.ts`
- Create: `apps/web/src/lib/mcp/confirm.int.test.ts`

- [ ] **Paso 1: ayudas.** En `int-helpers.ts` agregar (con `createClient` de `@supabase/supabase-js`; si el archivo ya importa `createClient as createServiceClient`, importar también `createClient`):

```ts
/** Cliente de Supabase que llama con el token OAuth de Claude (como lo hace /api/mcp). */
export function tokenClient(token: string) {
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export function tokenUserId(token: string): string {
  return (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sub: string }).sub
}
```

- [ ] **Paso 2: pruebas** `confirm.int.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { admin, cleanupUsers, createTestUser, oauthToken, tokenClient, tokenUserId } from './int-helpers'

let token: string
let other: string
let brandId: string
let accountId: string
let mediaId: string
const FUTURE = '2030-06-01T16:00:00.000Z'

beforeAll(async () => {
  token = await oauthToken(await createTestUser(true))
  other = await oauthToken(await createTestUser(true))
  const { data: brand, error } = await admin.from('brands').insert({ name: `Confirmar ${randomUUID().slice(0, 8)}` }).select('id').single()
  if (error) throw error
  brandId = brand.id
  const { data: account, error: accErr } = await admin.from('social_accounts')
    .insert({ brand_id: brandId, network: 'instagram', external_id: randomUUID(), display_name: '@confirmar' })
    .select('id').single()
  if (accErr) throw accErr
  accountId = account.id
  const { data: media, error: mediaErr } = await admin.from('media_assets').insert({
    brand_id: brandId, storage_path: `${brandId}/m1/foto.jpg`, kind: 'image', mime: 'image/jpeg', size_bytes: 1000,
    uploaded_at: new Date().toISOString(), probed_at: new Date().toISOString(), publish_mime: 'image/jpeg', publish_size_bytes: 1000, width: 1080, height: 1350,
    // Sin publish_path la base lo considera "todavía procesándose" (assert_post_publishable → media_not_ready).
    publish_path: `${brandId}/m1/publish.jpg`,
  }).select('id').single()
  if (mediaErr) throw mediaErr
  mediaId = media.id
})

afterAll(async () => {
  await admin.from('brands').delete().eq('id', brandId)
  await cleanupUsers()
})

/** Borrador de Claude con una red y un archivo, fecha tentativa en el futuro. */
async function draft(): Promise<string> {
  const { data, error } = await tokenClient(token).rpc('save_claude_draft', {
    p_brand_id: brandId, p_base_caption: 'Prueba', p_scheduled_at: FUTURE,
    p_targets: [{ social_account_id: accountId, format: 'post', caption_override: '', options: {}, media_ids: [mediaId] }],
  })
  if (error) throw error
  return data as string
}

async function prepare(action: string, postId: string, at?: string, who = token): Promise<string> {
  const { data, error } = await tokenClient(who).rpc('prepare_confirmation', { p_action: action, p_post_id: postId, p_scheduled_at: at })
  if (error) throw error
  return data as string
}

const confirm = (id: string, who = token) => tokenClient(who).rpc('confirm_action', { p_confirmation_id: id })

async function statuses(postId: string) {
  const { data } = await admin.from('post_targets').select('status').eq('post_id', postId)
  return data?.map((t) => t.status)
}

describe('confirmar con token de Claude', () => {
  it('programar deja la publicación programada y aprobada por quien confirma', async () => {
    const postId = await draft()
    const { data, error } = await confirm(await prepare('schedule', postId, FUTURE))
    expect(error).toBeNull()
    expect((data as { action: string }).action).toBe('schedule')
    expect(await statuses(postId)).toEqual(['scheduled'])
    const { data: post } = await admin.from('posts').select('approved_by, scheduled_at').eq('id', postId).single()
    expect(post?.approved_by).toBe(tokenUserId(token))
    expect(new Date(post!.scheduled_at!).toISOString()).toBe(FUTURE)
  })

  it('preparar no cambia nada', async () => {
    const postId = await draft()
    await prepare('schedule', postId, FUTURE)
    expect(await statuses(postId)).toEqual(['draft'])
  })

  it('una confirmación se usa una sola vez', async () => {
    const postId = await draft()
    const id = await prepare('schedule', postId, FUTURE)
    expect((await confirm(id)).error).toBeNull()
    expect((await confirm(id)).error?.message).toContain('confirmation_used')
  })

  it('otra persona no puede usar mi confirmación', async () => {
    const postId = await draft()
    const id = await prepare('schedule', postId, FUTURE)
    expect((await confirm(id, other)).error?.message).toContain('confirmation_not_found')
    expect(await statuses(postId)).toEqual(['draft'])
  })

  it('vence a los 10 minutos', async () => {
    const postId = await draft()
    const id = await prepare('schedule', postId, FUTURE)
    await admin.from('claude_confirmations').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', id)
    expect((await confirm(id)).error?.message).toContain('confirmation_expired')
  })

  it('si la publicación cambió, no se ejecuta', async () => {
    const postId = await draft()
    const id = await prepare('schedule', postId, FUTURE)
    await admin.from('posts').update({ base_caption: 'Cambiado en el panel' }).eq('id', postId)
    expect((await confirm(id)).error?.message).toContain('confirmation_stale')
    expect(await statuses(postId)).toEqual(['draft'])
  })

  it('publicar ya programa en unos 2 minutos', async () => {
    const postId = await draft()
    expect((await confirm(await prepare('publish_now', postId))).error).toBeNull()
    const { data: post } = await admin.from('posts').select('scheduled_at').eq('id', postId).single()
    const inMs = new Date(post!.scheduled_at!).getTime() - Date.now()
    expect(inMs).toBeGreaterThan(60_000)
    expect(inMs).toBeLessThan(180_000)
    expect(await statuses(postId)).toEqual(['scheduled'])
  })

  it('cambiar fecha y desprogramar', async () => {
    const postId = await draft()
    await confirm(await prepare('schedule', postId, FUTURE))
    const later = '2030-07-01T16:00:00.000Z'
    expect((await confirm(await prepare('reschedule', postId, later))).error).toBeNull()
    const { data: post } = await admin.from('posts').select('scheduled_at').eq('id', postId).single()
    expect(new Date(post!.scheduled_at!).toISOString()).toBe(later)
    expect(await statuses(postId)).toEqual(['scheduled'])
    expect((await confirm(await prepare('unschedule', postId))).error).toBeNull()
    expect(await statuses(postId)).toEqual(['draft'])
  })

  it('aprobar algo por aprobar', async () => {
    const postId = await draft()
    await admin.from('post_targets').update({ status: 'pending_approval' } as never).eq('post_id', postId)
    expect((await confirm(await prepare('approve', postId))).error).toBeNull()
    expect(await statuses(postId)).toEqual(['scheduled'])
    const { data: post } = await admin.from('posts').select('approved_by').eq('id', postId).single()
    expect(post?.approved_by).toBe(tokenUserId(token))
  })

  it('programar rechaza una fecha pasada al preparar', async () => {
    const postId = await draft()
    const { error } = await tokenClient(token).rpc('prepare_confirmation', { p_action: 'schedule', p_post_id: postId, p_scheduled_at: '2020-01-01T00:00:00Z' })
    expect(error?.message).toContain('scheduled_at_in_past')
  })
})
```

- [ ] **Paso 3:** Run: `pnpm test:web-int -- confirm` → 10 passed. Si alguna falla, revisar primero la migración (Tarea 1), no relajar la prueba.

- [ ] **Paso 4: commit** `test(web): confirmaciones de Claude con token OAuth real` y `git push`.

---

### Tarea 8: flujo completo por MCP

**Files:**
- Modify: `apps/web/src/lib/mcp/handler.int.test.ts`

- [ ] **Paso 1: lista de herramientas.** En la prueba "lista las herramientas y marca las de solo lectura", la lista completa pasa a ser:

```ts
      'confirm', 'create_draft', 'get_agenda', 'get_pautas', 'get_post', 'import_media_from_url', 'list_brands', 'list_campaigns', 'list_pending', 'move_draft',
      'prepare_approve', 'prepare_publish_now', 'prepare_reschedule', 'prepare_schedule', 'prepare_unschedule', 'search_media', 'update_draft',
```

(la lista de solo lectura no cambia). Agregar al final de esa prueba:

```ts
    const destructive = tools.filter((t) => (t.annotations as { destructiveHint?: boolean } | undefined)?.destructiveHint).map((t) => t.name).sort()
    expect(destructive).toEqual(['confirm', 'prepare_approve', 'prepare_publish_now', 'prepare_reschedule', 'prepare_schedule', 'prepare_unschedule'])
```

- [ ] **Paso 2: archivo publicable.** En el `beforeAll`, al `insert` de `media_assets` (el de `mediaId`) agregar `publish_path: \`${brandId}/m1/publish.jpg\`,`. Sin eso `confirm` falla con `media_not_ready`. Correr `pnpm test:web-int` y comprobar que las 29 pruebas de antes siguen pasando (si alguna esperaba el archivo "procesándose", ajustar solo esa expectativa).

- [ ] **Paso 3: pruebas nuevas** (dentro del mismo `describe`, después de las de borradores):

```ts
  it('crear → preparar → confirmar deja la publicación programada y registrada', async () => {
    const created = await toolText(member, 'create_draft', { brand_id: brandId, caption: 'Va a salir', targets: [{ account_id: accountId }], media_ids: [mediaId], date: '2030-04-01T10:00' })
    const id = created.match(/id ([0-9a-f-]{36})/)![1]
    const prepared = await toolText(member, 'prepare_schedule', { post_id: id })
    expect(prepared).toContain('Programar · ')
    expect(prepared).toContain('Cuándo: 2030-04-01 10:00 (America/Mexico_City)')
    expect(await toolText(member, 'get_post', { post_id: id })).toContain('Borrador')
    const confirmationId = prepared.match(/confirmation_id ([0-9a-f-]{36})/)![1]
    expect(await toolText(member, 'confirm', { confirmation_id: confirmationId })).toContain('Programada para el 2030-04-01 10:00')
    expect(await toolText(member, 'get_post', { post_id: id })).toContain('Programada')
    expect(await toolText(member, 'confirm', { confirmation_id: confirmationId })).toContain('ya se usó')
    const { data: log } = await admin.from('claude_actions').select('tool, result').in('entity', [id, confirmationId]).order('id')
    expect(log?.map((l) => `${l.tool}:${l.result}`)).toEqual(['create_draft:ok', 'prepare_schedule:ok', 'confirm:ok', 'confirm:rejected'])
  })

  it('prepare_schedule no deja programar con avisos en rojo', async () => {
    const created = await toolText(member, 'create_draft', { brand_id: brandId, caption: 'Sin foto', targets: [{ account_id: accountId }], date: '2030-04-01T10:00' })
    const id = created.match(/id ([0-9a-f-]{36})/)![1]
    expect(await toolText(member, 'prepare_schedule', { post_id: id })).toContain('Corrige los avisos en rojo antes de programar.')
  })

  it('prepare_* rechaza lo que ya se publicó', async () => {
    expect(await toolText(member, 'prepare_schedule', { post_id: postId, date: '2030-05-01T10:00' })).toContain('Ya está saliendo o salió')
    expect(await toolText(member, 'prepare_approve', { post_id: postId })).toContain('No hay nada por aprobar.')
  })

  it('quien no es del equipo no puede preparar', async () => {
    expect(await toolText(outsider, 'prepare_unschedule', { post_id: postId })).toContain('no existe o no es visible')
  })
```

Nota: el `confirm:rejected` queda con `entity` = id de la confirmación (no hay publicación porque la base lo rechazó); por eso la consulta busca ambos ids.

- [ ] **Paso 4:** Run: `pnpm test:web-int` → todo PASS (29 de antes + 4 nuevas + 10 de `confirm.int.test.ts`).

- [ ] **Paso 5:** Run: `pnpm --filter @programador/web exec vitest run && pnpm --filter @programador/web exec tsc --noEmit` → PASS, sin errores.

- [ ] **Paso 6: commit** `test(web): flujo de confirmación por MCP` y `git push`.

---

### Tarea 9: revisión a mano en local

- [ ] **Paso 1:** con el servidor de desarrollo (preview `web` de `.claude/launch.json`), programar desde el editor del panel una publicación de prueba en local y desprogramarla: debe funcionar igual que antes (la validación ahora sale de `checkScheduleReady`).
- [ ] **Paso 2:** abrir `/equipo`: las acciones de las pruebas aparecen con los textos nuevos ("Preparó programar", "Confirmó una acción").

---

### Tarea 10: producción (solo con "Despliega")

- [ ] **Paso 1:** la persona sube la migración: `supabase db push --remote` (debe listar solo `20261130000001_claude_confirmations.sql`). Comprobar con `supabase migration list --remote`.
- [ ] **Paso 2:** cuando diga "Despliega": `git switch main && git pull --ff-only && git merge --ff-only mcp-0c && git push`, luego `scripts/deploy.sh 77.42.14.27`.
- [ ] **Paso 3:** desde la app de Claude (conversación nueva; si no aparecen las herramientas, reconectar el conector): crear un borrador de prueba en Freepi para mañana, `prepare_schedule`, revisar el resumen, confirmar, verlo programado en el calendario y en Equipo → Actividad de Claude. Después `prepare_unschedule` + confirmar y borrarlo desde el panel. Pedir permiso a la persona antes de crear algo real.
- [ ] **Paso 4:** anotar "Resultado de 0c" al final de `docs/specs/2026-11-18-mcp-planner.md` y actualizar la memoria `programador-redes-produccion.md`.
