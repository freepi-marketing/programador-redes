# Respuestas automáticas a comentarios: plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** que los comentarios repetitivos ("precio", "info") se respondan solos con un texto fijo de la marca. Lo que ninguna regla cubre, o lo delicado, sigue llegando a la Bandeja, a Telegram y a Claude como hoy.

**Diseño:** `docs/specs/2026-12-01-respuestas-automaticas.md`.

**Arquitectura:**
1. **Base:**
   - Tabla `comment_rules`, columnas nuevas en `brands` y en `post_comments`.
   - Funciones `normalize_comment_text` y `match_comment_rule`.
   - Un disparador `before insert` en `post_comments` que encola la respuesta, con el texto ya elegido.
   - Para el worker: `claim_auto_replies` y `finish_auto_reply`.
2. **Paquete nuevo `@programador/comments`:** `replyToComment` y el enviador salen de `apps/web` para que la web y el worker usen el mismo código.
3. **Worker:** la tarea `auto-replies`, en cada vuelta y en segundo plano.
4. **Telegram:** no avisa de lo automático, salvo si falla o se cancela. El reporte semanal cuenta las respuestas automáticas.
5. **Panel:**
   - Sección "Respuestas automáticas" en la marca, con su editor de reglas y una caja de prueba.
   - En la Bandeja, etiquetas de estado y el filtro "Automáticas".
6. **MCP:** `list_comments` muestra el estado automático y `prepare_reply` rechaza lo que está en cola.

**Stack:** Next.js 15, Supabase (Postgres 15, `unaccent`), supabase-js 2.118, zod 4, vitest.

**Reglas del repo:**
- **Migraciones:**
  - Nunca `supabase db reset`.
  - En local: `supabase migration up` y luego `pnpm db:types`.
  - En la nube las sube la persona con `supabase db push --remote`, siempre antes de desplegar el código que las usa.
- **Compilar y desplegar:** nunca `next build` en la Mac. Desplegar solo cuando la persona diga "Despliega".
- **Git:**
  - Trabajar en la rama `respuestas-automaticas` (desde `main`).
  - `git push` después de cada commit.
  - Mensajes en español que terminan con una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Textos:** lo que ven la persona o Claude va en español.
- **Errores nuevos de la base:** `errcode = 'P0001'` (o `P0002` para "no existe"); nunca 55000.
- **Pruebas:** `pnpm test:db` ya tiene 7 fallas previas (errcode 55000). Las pruebas nuevas deben pasar; esas 7 no se tocan.
- **Registros del worker:** nunca el texto de un comentario ni de una respuesta; solo ids y estados.

**Decisiones de este plan (además del diseño):**
- **Cómo se normaliza:**
  - Pasa a minúsculas, quita acentos (`unaccent`), cambia todo lo que no es letra ni número por un espacio y colapsa los espacios.
  - "Palabra completa" es `' ' || palabra || ' '` dentro de `' ' || texto || ' '`.
  - Así "¿Precio?" toca "precio", "info" no toca "información" y no hace falta escapar expresiones regulares.
  - Un emoji solo no puede ser palabra clave.
- **Relecturas:** Postgres corre el disparador `before insert` aunque el upsert termine en conflicto (la sincronización usa `ignoreDuplicates`). Por eso el disparador sale sin hacer nada si el comentario ya existe. Sin ese freno, cada relectura gastaría una variante. El diseño se corrige en la tarea 10.
- **El disparador nunca rompe la sincronización.** Si algo falla adentro, el comentario se guarda como siempre, sin respuesta automática, y la base deja un aviso.
- **Validación:**
  - Solo corre cuando cambian `keywords`, `replies` o `networks`. Avanzar `next_reply` o los contadores no vuelve a validar, para que conectar después una red con límite menor no rompa la sincronización.
  - El límite se mide sobre la plantilla. Si `{nombre}` la hace pasar del límite, el envío falla con el error de largo y avisa.
- **`{nombre}`:** se reemplaza por `author_name` tal como lo guarda la Bandeja. Si no hay nombre, se quita y se colapsan los espacios dobles.
- **La caja de prueba** usa `match_comment_rule` en modo vista previa: ignora el interruptor de la marca, incluye reglas pausadas y no mira `enabled_at`. Explica en qué estado quedaría de verdad (marca apagada o regla pausada).
- **Columna `auto_claimed_at` (no está en el diseño).** Si el worker se reinicia a mitad de un envío, lo que lleva más de 10 minutos en `sending` pasa a `verify` ("revisa en la red"). Nunca se reintenta a ciegas.
- **`replyToComment`:**
  - Acepta `userId: null` y un `auto: { ruleId }`.
  - Sin `auto`, rechaza lo que está en `queued` o `sending`: la Bandeja y Claude no pisan a la regla.
  - Con `auto`, exige `sending`.
  - Devuelve `retry: true` cuando conviene reintentar: límite de Meta, Zernio 429 u otro envío en curso.
- **Resultados en el worker:**
  - `ok`: `sent`.
  - `alreadyAnswered`: `cancelled`, sin aviso, porque alguien ya lo respondió.
  - `verify`: `verify`.
  - `retry`: vuelve a `queued`.
  - Cualquier otro error: `failed`, con aviso.
  - Una excepción inesperada: `verify`, para no arriesgar una respuesta doble.
- **Contadores:**
  - La respuesta que se guarda como propia lleva `auto_rule_id`; así la Bandeja la marca "De la marca · automática".
  - El reporte semanal cuenta los comentarios con `auto_state = 'sent'` y `replied_at` en la semana.
- **Reglas:**
  - Se crean pausadas.
  - El orden se cambia con `move_comment_rule` (intercambia con la vecina).
  - La posición nueva es la última.
- **"Publicaciones específicas":** se eligen de las 30 publicaciones más recientes de la marca en `comment_posts`.

**Fuera de esta etapa:** respuestas con IA, clasificación por intención, tope por hora o por persona, mensajes directos, reglas desde Claude, ocultar o borrar comentarios.

---

## Archivos

| Archivo | Qué |
| --- | --- |
| `supabase/migrations/20261204000001_comment_rules.sql` | `unaccent`, normalizar, columnas de `brands` y `post_comments`, tabla `comment_rules`, validación, RLS, `move_comment_rule` |
| `supabase/migrations/20261204000002_comment_auto_match.sql` | `match_comment_rule` y disparador de `post_comments` |
| `supabase/migrations/20261204000003_auto_reply_worker.sql` | `claim_auto_replies`, `finish_auto_reply`, vista de Telegram, filtro de la Bandeja |
| `packages/db/tests/auto-replies.test.ts` | Pruebas de la base |
| `packages/comments/*` | Paquete nuevo: `reply.ts`, `send.ts`, `index.ts` y pruebas |
| `apps/web/src/lib/comments/reply.ts`, `reply.test.ts` | Se borran (se mueven al paquete) |
| `apps/web/src/lib/comments/send.ts` | Arma el enviador con los clientes de la web |
| `apps/web/src/app/(app)/bandeja/actions.ts`, `apps/web/src/app/api/mcp/route.ts`, `apps/web/src/lib/mcp/handler.ts`, `server.ts`, `handler.int.test.ts` | Importan de `@programador/comments` |
| `apps/web/package.json`, `apps/web/next.config.ts`, `apps/worker/package.json` | Dependencia nueva |
| `apps/worker/src/jobs/auto-replies.ts` (+ `.test.ts`) | Tarea del worker |
| `apps/worker/src/index.ts` | Conectar la tarea |
| `apps/worker/src/jobs/notify-telegram.ts` (+ test) | Nota "la respuesta automática falló" |
| `apps/worker/src/jobs/weekly-report.ts`, `weekly-report-format.ts` (+ test) | "N respuestas automáticas" |
| `apps/web/src/lib/comments/rules.ts` (+ `.test.ts`) | Funciones puras: palabras, límites, errores, etiquetas |
| `apps/web/src/app/(app)/brands/[id]/auto-reply-actions.ts` | Acciones del servidor |
| `apps/web/src/app/(app)/brands/[id]/auto-replies.tsx`, `auto-replies-settings.tsx`, `rule-row-actions.tsx`, `rule-tester.tsx` | Sección en la marca |
| `apps/web/src/app/(app)/brands/[id]/respuestas/nueva/page.tsx`, `[ruleId]/page.tsx`, `rule-form.tsx` | Editor de regla |
| `apps/web/src/app/(app)/brands/[id]/page.tsx` | Mostrar la sección |
| `apps/web/src/lib/comments/threads.ts`, `inbox.ts`, `apps/web/src/app/(app)/bandeja/page.tsx`, `comment-actions.tsx` | Etiquetas y filtro |
| `apps/web/src/lib/mcp/comments.ts` (+ test) | Estado automático y rechazo en `prepare_reply` |

---

### Tarea 0: rama

- [ ] **Paso 1:** crear la rama.

```bash
cd /Users/javierlara/Documents/Claude/Projects/programador-redes
git checkout main && git pull && git checkout -b respuestas-automaticas
```

- [ ] **Paso 2:** confirmar que la base local está arriba (`supabase status`). Si no, abrir Docker (`open -a Docker`) y `supabase start`.

---

### Tarea 1: reglas y columnas nuevas en la base

**Archivos:**
- Crear: `supabase/migrations/20261204000001_comment_rules.sql`
- Crear: `packages/db/tests/auto-replies.test.ts`

- [ ] **Paso 1: escribir las pruebas que fallan**

```ts
// packages/db/tests/auto-replies.test.ts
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

type Net = 'instagram' | 'facebook' | 'tiktok'
/** Marca con respuestas automáticas encendidas y una cuenta por red pedida. */
export async function brandWith(networks: Net[] = ['instagram'], enabled = true) {
  const { data: brand } = await admin.from('brands').insert({ name: `Auto ${randomUUID().slice(0, 8)}`, auto_replies_enabled: enabled }).select('id').single()
  const accounts: Record<string, string> = {}
  for (const network of networks) {
    const { data } = await admin.from('social_accounts')
      .insert({ brand_id: brand!.id, network, external_id: randomUUID(), display_name: `@${network}` }).select('id').single()
    accounts[network] = data!.id
  }
  return { brandId: brand!.id, accounts }
}

describe('normalize_comment_text', () => {
  it('minúsculas, sin acentos ni signos, espacios colapsados', async () => {
    const { data } = await admin.rpc('normalize_comment_text', { p_text: '  ¿Cuánto   CUESTA?? 🙏 Información ' })
    expect(data).toBe('cuanto cuesta informacion')
  })
})

describe('comment_rules', () => {
  it('guarda palabras normalizadas y sin repetir, y nace pausada al final', async () => {
    const { brandId } = await brandWith()
    const first = await member.from('comment_rules').insert({ brand_id: brandId, name: ' Precio ', keywords: ['Precio', 'precio', '¿Cuánto cuesta?', '  '], replies: [' Te escribimos por DM '] }).select('*').single()
    expect(first.error).toBeNull()
    expect(first.data).toMatchObject({ name: 'Precio', keywords: ['precio', 'cuanto cuesta'], replies: ['Te escribimos por DM'], enabled: false, enabled_at: null, position: 0 })
    const second = await member.from('comment_rules').insert({ brand_id: brandId, name: 'Info', keywords: ['info'], replies: ['Hola'] }).select('position').single()
    expect(second.data!.position).toBe(1)
  })

  it('rechaza reglas sin palabras o sin respuestas útiles', async () => {
    const { brandId } = await brandWith()
    const noWords = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['🙏'], replies: ['Hola'] })
    expect(noWords.error?.message).toBe('rule_no_keywords')
    const noReplies = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['info'], replies: ['  '] })
    expect(noReplies.error?.message).toBe('rule_no_replies')
  })

  it('mide el largo contra la red más corta: TikTok de la marca cuando no se eligen redes', async () => {
    const { brandId } = await brandWith(['instagram', 'tiktok'])
    const long = 'a'.repeat(151)
    const all = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['info'], replies: [long] })
    expect(all.error?.message).toBe('rule_reply_too_long:150')
    const onlyIg = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['info'], replies: [long], networks: ['instagram'] })
    expect(onlyIg.error).toBeNull()
  })

  it('al activarla se renueva enabled_at; contar envíos no vuelve a validar', async () => {
    const { brandId } = await brandWith(['instagram'])
    const { data: rule } = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['info'], replies: ['a'.repeat(300)] }).select('id').single()
    await member.from('comment_rules').update({ enabled: true }).eq('id', rule!.id)
    const on = (await admin.from('comment_rules').select('enabled_at').eq('id', rule!.id).single()).data!
    expect(on.enabled_at).not.toBeNull()
    // Conectar TikTok después no rompe nada hasta que se edite la regla.
    await admin.from('social_accounts').insert({ brand_id: brandId, network: 'tiktok', external_id: randomUUID(), display_name: '@tt' })
    const bump = await admin.from('comment_rules').update({ next_reply: 5, sent_count: 1 }).eq('id', rule!.id)
    expect(bump.error).toBeNull()
  })

  it('el equipo no toca contadores; quien no es del equipo no ve reglas', async () => {
    const { brandId } = await brandWith()
    const { data: rule } = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['info'], replies: ['Hola'] }).select('id').single()
    const counters = await member.from('comment_rules').update({ sent_count: 99 }).eq('id', rule!.id)
    expect(counters.error).not.toBeNull()
    const { data } = await outsider.from('comment_rules').select('id').eq('id', rule!.id)
    expect(data ?? []).toHaveLength(0)
  })

  it('move_comment_rule intercambia con la vecina', async () => {
    const { brandId } = await brandWith()
    const ids: string[] = []
    for (const name of ['a', 'b', 'c']) ids.push((await member.from('comment_rules').insert({ brand_id: brandId, name, keywords: [name + 'x'], replies: ['Hola'] }).select('id').single()).data!.id)
    expect((await member.rpc('move_comment_rule', { p_rule_id: ids[2]!, p_up: true })).error).toBeNull()
    const { data } = await member.from('comment_rules').select('name').eq('brand_id', brandId).order('position')
    expect(data!.map((r) => r.name)).toEqual(['a', 'c', 'b'])
    await member.rpc('move_comment_rule', { p_rule_id: ids[0]!, p_up: true }) // ya es la primera: no pasa nada
    expect((await member.from('comment_rules').select('name').eq('brand_id', brandId).order('position')).data!.map((r) => r.name)).toEqual(['a', 'c', 'b'])
  })

  it('palabras que bloquean se guardan normalizadas', async () => {
    const { brandId } = await brandWith()
    await member.from('brands').update({ auto_reply_block_words: ['Estafa', 'ESTAFA', 'Mal Servicio!'] }).eq('id', brandId)
    const { data } = await admin.from('brands').select('auto_reply_block_words').eq('id', brandId).single()
    expect(data!.auto_reply_block_words).toEqual(['estafa', 'mal servicio'])
  })
})
```

- [ ] **Paso 2: correr y ver que falla**

Correr: `pnpm test:db -- auto-replies`
Esperado: FALLA. No existe `comment_rules` (y TypeScript se queja de los tipos; vitest corre igual).

- [ ] **Paso 3: escribir la migración**

```sql
-- supabase/migrations/20261204000001_comment_rules.sql
-- Respuestas automáticas: reglas por marca y columnas para seguir cada respuesta.
create extension if not exists unaccent with schema extensions;

-- Minúsculas, sin acentos, todo lo que no es letra o número es espacio, espacios colapsados.
-- Con el diccionario explícito: con search_path vacío, unaccent(text) no lo encuentra.
create function public.normalize_comment_text(p_text text) returns text
language sql stable set search_path = ''
as $$
  select btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p_text, ''))), '[^[:alnum:]]+', ' ', 'g'))
$$;

-- Normaliza una lista: sin vacíos ni repetidos, en el orden en que llegaron.
create function public.normalize_comment_words(p_words text[]) returns text[]
language sql stable set search_path = ''
as $$
  select coalesce(array_agg(s.w order by s.first), '{}')
  from (
    select public.normalize_comment_text(u.x) as w, min(u.o) as first
    from unnest(coalesce(p_words, '{}')) with ordinality as u(x, o)
    group by 1
  ) s
  where s.w <> ''
$$;
grant execute on function public.normalize_comment_text(text), public.normalize_comment_words(text[]) to authenticated, service_role;

alter table public.brands
  add column auto_replies_enabled boolean not null default false,
  add column auto_reply_block_words text[] not null default '{}' check (cardinality(auto_reply_block_words) <= 100);
grant update (auto_replies_enabled, auto_reply_block_words) on public.brands to authenticated;

create function public.brands_normalize_block_words() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.auto_reply_block_words := public.normalize_comment_words(new.auto_reply_block_words);
  return new;
end $$;
create trigger brands_normalize_block_words before insert or update of auto_reply_block_words on public.brands
  for each row execute function public.brands_normalize_block_words();

create table public.comment_rules (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  -- Gana la menor.
  position integer not null default 0,
  keywords text[] not null check (cardinality(keywords) between 1 and 30),
  replies text[] not null check (cardinality(replies) between 1 and 5),
  -- null = todas.
  networks text[] check (networks is null or (cardinality(networks) >= 1 and networks <@ array['instagram', 'facebook', 'tiktok'])),
  origin text not null default 'todos' check (origin in ('todos', 'organico', 'anuncios')),
  -- null = todas; cada una 'social_account_id|external_post_id'.
  post_keys text[] check (post_keys is null or cardinality(post_keys) between 1 and 50),
  max_length integer check (max_length is null or max_length between 1 and 8000),
  enabled boolean not null default false,
  -- Solo responde comentarios de después de activarla.
  enabled_at timestamptz,
  next_reply integer not null default 0,
  sent_count integer not null default 0,
  last_sent_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index comment_rules_brand on public.comment_rules (brand_id, position);

-- Valida al crear o al cambiar palabras, respuestas o redes. Avanzar contadores no valida:
-- si después se conecta una red con límite menor, la sincronización no se rompe (el envío falla y avisa).
create function public.comment_rules_validate() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_limit integer;
  v_reply text;
begin
  if tg_op = 'INSERT' or new.keywords is distinct from old.keywords or new.replies is distinct from old.replies
     or new.networks is distinct from old.networks or new.name is distinct from old.name then
    new.name := btrim(new.name);
    new.keywords := public.normalize_comment_words(new.keywords);
    if cardinality(new.keywords) = 0 then raise exception 'rule_no_keywords' using errcode = 'P0001'; end if;
    new.replies := array(select btrim(r) from unnest(new.replies) r where btrim(r) <> '');
    if cardinality(new.replies) = 0 then raise exception 'rule_no_replies' using errcode = 'P0001'; end if;
    -- Mismos límites que COMMENT_TEXT_LIMIT en @programador/publishers/rules.
    select min(case n when 'tiktok' then 150 when 'instagram' then 2200 else 8000 end) into v_limit
    from unnest(coalesce(new.networks, (
      select array_agg(distinct a.network::text) from public.social_accounts a
      where a.brand_id = new.brand_id and a.network::text in ('instagram', 'facebook', 'tiktok')
    ), array['instagram'])) as n;
    foreach v_reply in array new.replies loop
      if char_length(v_reply) > v_limit then raise exception 'rule_reply_too_long:%', v_limit using errcode = 'P0001'; end if;
    end loop;
    new.updated_at := now();
  end if;
  if tg_op = 'INSERT' then
    new.position := coalesce((select max(r.position) + 1 from public.comment_rules r where r.brand_id = new.brand_id), 0);
    new.next_reply := 0;
    new.sent_count := 0;
    new.last_sent_at := null;
  end if;
  if new.enabled and (tg_op = 'INSERT' or not old.enabled) then
    new.enabled_at := now();
    new.updated_at := now();
  elsif not new.enabled and tg_op = 'UPDATE' and old.enabled then
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger comment_rules_validate before insert or update on public.comment_rules
  for each row execute function public.comment_rules_validate();

alter table public.comment_rules enable row level security;
create policy comment_rules_team on public.comment_rules for all to authenticated
  using (public.is_team_member()) with check (public.is_team_member());
grant select, delete on public.comment_rules to authenticated;
grant insert (brand_id, name, keywords, replies, networks, origin, post_keys, max_length, enabled) on public.comment_rules to authenticated;
grant update (name, keywords, replies, networks, origin, post_keys, max_length, enabled, position) on public.comment_rules to authenticated;
grant all on public.comment_rules to service_role;

-- Sube o baja una regla intercambiando su lugar con la vecina. Con RLS de quien llama.
create function public.move_comment_rule(p_rule_id uuid, p_up boolean) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  r public.comment_rules;
  n public.comment_rules;
begin
  select * into r from public.comment_rules where id = p_rule_id for update;
  if not found then raise exception 'rule_not_found' using errcode = 'P0002'; end if;
  if p_up then
    select * into n from public.comment_rules x
    where x.brand_id = r.brand_id and (x.position, x.created_at) < (r.position, r.created_at)
    order by x.position desc, x.created_at desc limit 1 for update;
  else
    select * into n from public.comment_rules x
    where x.brand_id = r.brand_id and (x.position, x.created_at) > (r.position, r.created_at)
    order by x.position, x.created_at limit 1 for update;
  end if;
  if not found then return; end if;
  update public.comment_rules set position = n.position where id = r.id;
  update public.comment_rules set position = r.position where id = n.id;
end $$;
revoke all on function public.move_comment_rule(uuid, boolean) from public, anon;
grant execute on function public.move_comment_rule(uuid, boolean) to authenticated;

alter table public.post_comments
  add column auto_rule_id uuid references public.comment_rules (id) on delete set null,
  add column auto_state text check (auto_state in ('queued', 'sending', 'sent', 'failed', 'cancelled', 'verify')),
  add column auto_reply_text text,
  add column auto_error text,
  add column auto_queued_at timestamptz,
  -- Cuándo lo tomó el worker: si se queda en 'sending' (reinicio a mitad del envío) pasa a 'verify'.
  add column auto_claimed_at timestamptz;
create index post_comments_auto_queue on public.post_comments (auto_queued_at) where auto_state in ('queued', 'sending');
```

- [ ] **Paso 4: aplicar, generar tipos y correr**

```bash
supabase migration up && pnpm db:types
pnpm test:db -- auto-replies
```
Esperado: PASAN las pruebas de `normalize_comment_text` y `comment_rules`.

Si `update ... (sent_count)` del equipo no falla: revisar que no haya un `grant update on public.comment_rules` sin columnas en otra migración (`grep -n "comment_rules" supabase/migrations/*`).

- [ ] **Paso 5: commit**

```bash
git add supabase/migrations/20261204000001_comment_rules.sql packages/db/src/types.ts packages/db/tests/auto-replies.test.ts
git commit -m "feat(db): reglas de respuesta automática y columnas de seguimiento

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push -u origin respuestas-automaticas
```

---

### Tarea 2: qué regla aplica y el disparador

**Archivos:**
- Crear: `supabase/migrations/20261204000002_comment_auto_match.sql`
- Modificar: `packages/db/tests/auto-replies.test.ts`

- [ ] **Paso 1: escribir las pruebas que fallan** (agregar al final del archivo)

```ts
async function rule(brandId: string, over: Partial<Database['public']['Tables']['comment_rules']['Insert']> = {}) {
  const { data, error } = await admin.from('comment_rules').insert({ brand_id: brandId, name: 'r', keywords: ['precio'], replies: ['Te escribimos por DM'], enabled: true, ...over }).select('id').single()
  if (error) throw error
  return data!.id
}
async function comment(accountId: string, brandId: string, over: Record<string, unknown> = {}) {
  const row = { social_account_id: accountId, brand_id: brandId, external_comment_id: randomUUID(), external_post_id: 'p1', author_name: 'ana', text: '¿Precio?', commented_at: new Date().toISOString(), ...over }
  const { data, error } = await admin.from('post_comments').insert(row).select('id, auto_state, auto_rule_id, auto_reply_text, auto_queued_at').single()
  if (error) throw error
  return { ...data!, row }
}

describe('disparador de respuesta automática', () => {
  it('encola con la variante y el nombre ya puestos', async () => {
    const { brandId, accounts } = await brandWith()
    const id = await rule(brandId, { replies: ['Hola {nombre}, te escribimos', 'Gracias {nombre}!'] })
    const a = await comment(accounts.instagram!, brandId)
    expect(a).toMatchObject({ auto_state: 'queued', auto_rule_id: id, auto_reply_text: 'Hola ana, te escribimos' })
    expect(a.auto_queued_at).not.toBeNull()
    const b = await comment(accounts.instagram!, brandId, { author_name: null })
    expect(b.auto_reply_text).toBe('Gracias !')
    const c = await comment(accounts.instagram!, brandId)
    expect(c.auto_reply_text).toBe('Hola ana, te escribimos')
  })

  it('palabra completa, sin importar acentos ni mayúsculas; frases', async () => {
    const { brandId, accounts } = await brandWith()
    await rule(brandId, { keywords: ['info', 'cuanto cuesta'] })
    expect((await comment(accounts.instagram!, brandId, { text: 'Quiero INFO!!' })).auto_state).toBe('queued')
    expect((await comment(accounts.instagram!, brandId, { text: 'más información por favor' })).auto_state).toBeNull()
    expect((await comment(accounts.instagram!, brandId, { text: '¿Cuánto   cuesta?' })).auto_state).toBe('queued')
  })

  it('no responde: marca apagada, palabra que bloquea, propios, leídos, anteriores a activar, pausada', async () => {
    const off = await brandWith(['instagram'], false)
    await rule(off.brandId)
    expect((await comment(off.accounts.instagram!, off.brandId)).auto_state).toBeNull()

    const { brandId, accounts } = await brandWith()
    await admin.from('brands').update({ auto_reply_block_words: ['estafa'] }).eq('id', brandId)
    const ruleId = await rule(brandId)
    const ig = accounts.instagram!
    expect((await comment(ig, brandId, { text: 'Precio? esto es una ESTAFA' })).auto_state).toBeNull()
    expect((await comment(ig, brandId, { is_own: true })).auto_state).toBeNull()
    expect((await comment(ig, brandId, { status: 'read' })).auto_state).toBeNull()
    expect((await comment(ig, brandId, { commented_at: new Date(Date.now() - 3600_000).toISOString() })).auto_state).toBeNull()
    await admin.from('comment_rules').update({ enabled: false }).eq('id', ruleId)
    expect((await comment(ig, brandId)).auto_state).toBeNull()
  })

  it('filtros: red, origen, publicación y largo; gana la primera por posición', async () => {
    const { brandId, accounts } = await brandWith(['instagram', 'facebook'])
    const ig = accounts.instagram!
    const fb = accounts.facebook!
    const onlyFb = await rule(brandId, { networks: ['facebook'] })
    const ads = await rule(brandId, { origin: 'anuncios' })
    const post = await rule(brandId, { post_keys: [`${ig}|p9`] })
    const short = await rule(brandId, { max_length: 10 })
    expect((await comment(fb, brandId)).auto_rule_id).toBe(onlyFb)
    await admin.from('comment_posts').insert({ social_account_id: ig, brand_id: brandId, external_post_id: 'ad1', published_at: new Date().toISOString(), is_ad: true })
    expect((await comment(ig, brandId, { external_post_id: 'ad1' })).auto_rule_id).toBe(ads)
    expect((await comment(ig, brandId, { external_post_id: 'p9' })).auto_rule_id).toBe(post)
    expect((await comment(ig, brandId, { text: 'precio?' })).auto_rule_id).toBe(short)
    expect((await comment(ig, brandId, { text: 'precio de todo por favor gracias' })).auto_state).toBeNull()
  })

  it('una relectura del mismo comentario no gasta variante ni cambia nada', async () => {
    const { brandId, accounts } = await brandWith()
    const id = await rule(brandId, { replies: ['uno', 'dos'] })
    const first = await comment(accounts.instagram!, brandId)
    const again = await admin.from('post_comments').upsert({ ...first.row, text: 'otra cosa precio' }, { onConflict: 'social_account_id,external_comment_id', ignoreDuplicates: true })
    expect(again.error).toBeNull()
    const { data } = await admin.from('comment_rules').select('next_reply').eq('id', id).single()
    expect(data!.next_reply).toBe(1)
  })

  it('la caja de prueba ignora interruptor y pausa, y dice por qué no', async () => {
    const { brandId, accounts } = await brandWith(['instagram'], false)
    const id = await rule(brandId, { enabled: false })
    await admin.from('brands').update({ auto_reply_block_words: ['estafa'] }).eq('id', brandId)
    const test = (text: string) => member.rpc('match_comment_rule', { p_brand_id: brandId, p_network: 'instagram', p_is_ad: false, p_post_key: `${accounts.instagram}|p1`, p_text: text, p_at: new Date().toISOString(), p_preview: true })
    expect((await test('precio?')).data).toEqual([{ rule_id: id, reason: 'match' }])
    expect((await test('hola')).data).toEqual([{ rule_id: null, reason: 'no_match' }])
    expect((await test('precio estafa')).data).toEqual([{ rule_id: null, reason: 'blocked:estafa' }])
  })
})
```

- [ ] **Paso 2: correr y ver que falla**

Correr: `pnpm test:db -- auto-replies`
Esperado: FALLA. `auto_state` sigue en null y no existe `match_comment_rule`.

- [ ] **Paso 3: escribir la migración**

```sql
-- supabase/migrations/20261204000002_comment_auto_match.sql
-- Qué regla respondería un comentario. La usan el disparador y la caja de prueba del panel.
-- p_preview (caja de prueba): ignora el interruptor de la marca, incluye pausadas y no mira enabled_at.
create function public.match_comment_rule(
  p_brand_id uuid, p_network text, p_is_ad boolean, p_post_key text, p_text text, p_at timestamptz, p_preview boolean default false
) returns table (rule_id uuid, reason text)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_enabled boolean;
  v_block text[];
  v_text text := ' ' || public.normalize_comment_text(p_text) || ' ';
  v_word text;
begin
  select b.auto_replies_enabled, b.auto_reply_block_words into v_enabled, v_block from public.brands b where b.id = p_brand_id;
  if not found then return query select null::uuid, 'no_brand'::text; return; end if;
  if not v_enabled and not p_preview then return query select null::uuid, 'off'::text; return; end if;
  foreach v_word in array v_block loop
    if position(' ' || v_word || ' ' in v_text) > 0 then return query select null::uuid, 'blocked:' || v_word; return; end if;
  end loop;
  return query
    select r.id, 'match'::text
    from public.comment_rules r
    where r.brand_id = p_brand_id
      and (p_preview or (r.enabled and r.enabled_at <= p_at))
      and (r.networks is null or p_network = any (r.networks))
      and (r.origin = 'todos' or (r.origin = 'anuncios') = p_is_ad)
      and (r.post_keys is null or p_post_key = any (r.post_keys))
      and (r.max_length is null or char_length(btrim(p_text)) <= r.max_length)
      and exists (select 1 from unnest(r.keywords) k where position(' ' || k || ' ' in v_text) > 0)
    order by r.position, r.created_at
    limit 1;
  if not found then return query select null::uuid, 'no_match'::text; end if;
end $$;
revoke all on function public.match_comment_rule(uuid, text, boolean, text, text, timestamptz, boolean) from public, anon;
grant execute on function public.match_comment_rule(uuid, text, boolean, text, text, timestamptz, boolean) to authenticated, service_role;

-- Encola la respuesta al guardar un comentario nuevo de alguien más. Nunca rompe la sincronización:
-- si algo falla, el comentario entra como siempre (sin respuesta automática).
create function public.post_comments_auto_reply() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_network text;
  v_is_ad boolean;
  v_rule uuid;
  v_replies text[];
  v_n integer;
  v_text text;
begin
  if new.is_own or new.status <> 'new' or new.auto_state is not null then return new; end if;
  -- Postgres corre este disparador aunque el upsert termine en conflicto: lo que ya existe no se toca.
  if exists (select 1 from public.post_comments c where c.social_account_id = new.social_account_id and c.external_comment_id = new.external_comment_id) then
    return new;
  end if;
  begin
    select a.network::text into v_network from public.social_accounts a where a.id = new.social_account_id;
    select coalesce(bool_or(p.is_ad), false) into v_is_ad from public.comment_posts p
    where p.social_account_id = new.social_account_id and p.external_post_id = new.external_post_id;
    select m.rule_id into v_rule
    from public.match_comment_rule(new.brand_id, v_network, v_is_ad, new.social_account_id::text || '|' || new.external_post_id, new.text, new.commented_at) m;
    if v_rule is null then return new; end if;
    update public.comment_rules set next_reply = next_reply + 1 where id = v_rule returning replies, next_reply - 1 into v_replies, v_n;
    v_text := v_replies[(v_n % cardinality(v_replies)) + 1];
    v_text := btrim(regexp_replace(replace(v_text, '{nombre}', coalesce(new.author_name, '')), '[ \t]{2,}', ' ', 'g'));
    new.auto_rule_id := v_rule;
    new.auto_state := 'queued';
    new.auto_queued_at := now();
    new.auto_reply_text := v_text;
  exception when others then
    raise warning 'post_comments_auto_reply: % (%)', sqlerrm, sqlstate;
  end;
  return new;
end $$;
create trigger post_comments_auto_reply before insert on public.post_comments
  for each row execute function public.post_comments_auto_reply();
```

- [ ] **Paso 4: aplicar, tipos y correr**

```bash
supabase migration up && pnpm db:types
pnpm test:db -- auto-replies
pnpm test:db -- comments
```
Esperado: PASAN `auto-replies` y las pruebas previas de comentarios (las marcas de esas pruebas tienen el interruptor apagado).

- [ ] **Paso 5: commit**

```bash
git add supabase/migrations/20261204000002_comment_auto_match.sql packages/db/src/types.ts packages/db/tests/auto-replies.test.ts
git commit -m "feat(db): encolar respuesta automática al guardar un comentario

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

---

### Tarea 3: lo que usa el worker, Telegram y el filtro de la Bandeja

**Archivos:**
- Crear: `supabase/migrations/20261204000003_auto_reply_worker.sql`
- Modificar: `packages/db/tests/auto-replies.test.ts`

- [ ] **Paso 1: escribir las pruebas que fallan**

```ts
const state = async (id: string) => (await admin.from('post_comments').select('auto_state, auto_error, notified_at').eq('id', id).single()).data!

describe('claim_auto_replies y finish_auto_reply', () => {
  it('toma los más viejos, los pasa a sending y cierra cada resultado', async () => {
    const { brandId, accounts } = await brandWith()
    const ruleId = await rule(brandId)
    const a = await comment(accounts.instagram!, brandId)
    const b = await comment(accounts.instagram!, brandId)
    const { data: claimed, error } = await admin.rpc('claim_auto_replies', { p_limit: 500 })
    expect(error).toBeNull()
    const mine = (claimed ?? []).filter((c) => c.id === a.id || c.id === b.id)
    expect(mine).toHaveLength(2)
    expect(mine[0]).toMatchObject({ auto_rule_id: ruleId, auto_reply_text: 'Te escribimos por DM' })
    expect((await state(a.id)).auto_state).toBe('sending')

    await admin.rpc('finish_auto_reply', { p_comment_id: a.id, p_outcome: 'sent' })
    expect((await state(a.id)).auto_state).toBe('sent')
    expect((await state(a.id)).notified_at).not.toBeNull()
    const r = (await admin.from('comment_rules').select('sent_count, last_sent_at').eq('id', ruleId).single()).data!
    expect(r.sent_count).toBe(1)
    expect(r.last_sent_at).not.toBeNull()

    await admin.rpc('finish_auto_reply', { p_comment_id: b.id, p_outcome: 'failed', p_error: 'La red rechazó la respuesta: x' })
    expect(await state(b.id)).toMatchObject({ auto_state: 'failed', auto_error: 'La red rechazó la respuesta: x', notified_at: null })
    // Repetir el cierre no hace nada: solo se cierra lo que está en sending.
    await admin.rpc('finish_auto_reply', { p_comment_id: b.id, p_outcome: 'sent' })
    expect((await state(b.id)).auto_state).toBe('failed')
  })

  it('retry vuelve a la cola; answered cancela sin aviso; verify queda para revisar', async () => {
    const { brandId, accounts } = await brandWith()
    await rule(brandId)
    const [a, b, c] = [await comment(accounts.instagram!, brandId), await comment(accounts.instagram!, brandId), await comment(accounts.instagram!, brandId)]
    await admin.rpc('claim_auto_replies', { p_limit: 500 })
    await admin.rpc('finish_auto_reply', { p_comment_id: a.id, p_outcome: 'retry' })
    await admin.rpc('finish_auto_reply', { p_comment_id: b.id, p_outcome: 'answered', p_error: 'Ya se respondió este comentario.' })
    await admin.rpc('finish_auto_reply', { p_comment_id: c.id, p_outcome: 'verify', p_error: 'No sabemos si salió.' })
    expect((await state(a.id)).auto_state).toBe('queued')
    expect(await state(b.id)).toMatchObject({ auto_state: 'cancelled' })
    expect((await state(b.id)).notified_at).not.toBeNull()
    expect((await state(c.id)).auto_state).toBe('verify')
  })

  it('cancela si la marca se apagó, la regla se pausó o borró, o pasaron 24 h; no toma cuentas con cuota alta', async () => {
    const off = await brandWith()
    await rule(off.brandId)
    const x = await comment(off.accounts.instagram!, off.brandId)
    await admin.from('brands').update({ auto_replies_enabled: false }).eq('id', off.brandId)

    const { brandId, accounts } = await brandWith()
    const paused = await rule(brandId)
    const y = await comment(accounts.instagram!, brandId)
    await admin.from('comment_rules').update({ enabled: false }).eq('id', paused)
    const gone = await rule(brandId, { keywords: ['info'] })
    const z = await comment(accounts.instagram!, brandId, { text: 'info' })
    await admin.from('comment_rules').delete().eq('id', gone)
    const live = await rule(brandId, { keywords: ['hola'] })
    const old = await comment(accounts.instagram!, brandId, { text: 'hola' })
    await admin.from('post_comments').update({ auto_queued_at: new Date(Date.now() - 25 * 3600_000).toISOString() }).eq('id', old.id)
    expect(live).toBeTruthy()

    const quota = await brandWith()
    await rule(quota.brandId)
    const q = await comment(quota.accounts.instagram!, quota.brandId)
    await admin.from('social_accounts').update({ quota_high_until: new Date(Date.now() + 3600_000).toISOString() }).eq('id', quota.accounts.instagram!)

    const { data } = await admin.rpc('claim_auto_replies', { p_limit: 500 })
    const ids = (data ?? []).map((c) => c.id)
    for (const id of [x.id, y.id, z.id, old.id, q.id]) expect(ids).not.toContain(id)
    expect(await state(x.id)).toMatchObject({ auto_state: 'cancelled', auto_error: 'Las respuestas automáticas de la marca están apagadas.' })
    expect(await state(y.id)).toMatchObject({ auto_state: 'cancelled', auto_error: 'La regla está pausada.' })
    expect(await state(z.id)).toMatchObject({ auto_state: 'cancelled', auto_error: 'La regla se borró.' })
    expect(await state(old.id)).toMatchObject({ auto_state: 'cancelled', auto_error: 'Pasaron más de 24 horas sin poder enviarla.' })
    expect((await state(q.id)).auto_state).toBe('queued')
  })

  it('lo que se quedó en sending más de 10 minutos pasa a verify', async () => {
    const { brandId, accounts } = await brandWith()
    await rule(brandId)
    const a = await comment(accounts.instagram!, brandId)
    await admin.from('post_comments').update({ auto_state: 'sending', auto_claimed_at: new Date(Date.now() - 11 * 60_000).toISOString() }).eq('id', a.id)
    await admin.rpc('claim_auto_replies', { p_limit: 500 })
    expect(await state(a.id)).toMatchObject({ auto_state: 'verify', auto_error: 'El envío se interrumpió; revisa en la red si salió.' })
  })

  it('el equipo no puede tomar ni cerrar respuestas automáticas', async () => {
    expect((await member.rpc('claim_auto_replies', { p_limit: 1 })).error).not.toBeNull()
  })
})

describe('Telegram y Bandeja con respuestas automáticas', () => {
  it('Telegram no ve lo que va en camino, salió o espera revisión; sí lo fallido y cancelado', async () => {
    const { brandId, accounts } = await brandWith()
    await rule(brandId)
    const queued = await comment(accounts.instagram!, brandId)
    const failed = await comment(accounts.instagram!, brandId)
    await admin.from('post_comments').update({ auto_state: 'failed', auto_error: 'x' }).eq('id', failed.id)
    const plain = await comment(accounts.instagram!, brandId, { text: 'hola' })
    const { data } = await admin.from('telegram_pending_comments').select('id, auto_state').in('id', [queued.id, failed.id, plain.id])
    expect(new Map((data ?? []).map((r) => [r.id, r.auto_state]))).toEqual(new Map([[failed.id, 'failed'], [plain.id, null]]))
  })

  it('filtro "automaticas" de la Bandeja', async () => {
    const { brandId, accounts } = await brandWith()
    await rule(brandId)
    await comment(accounts.instagram!, brandId, { external_post_id: 'auto-post' })
    await comment(accounts.instagram!, brandId, { external_post_id: 'plain-post', text: 'hola' })
    const { data } = await member.rpc('inbox_matching_posts', { p_account_ids: [accounts.instagram!], p_status: 'todos', p_origin: 'automaticas', p_limit: 10 })
    expect((data ?? []).map((r) => r.external_post_id)).toEqual(['auto-post'])
  })
})
```

- [ ] **Paso 2: correr y ver que falla**

Correr: `pnpm test:db -- auto-replies`
Esperado: FALLA. No existen `claim_auto_replies` ni `finish_auto_reply`, y la vista no tiene `auto_state`.

- [ ] **Paso 3: escribir la migración**

```sql
-- supabase/migrations/20261204000003_auto_reply_worker.sql
-- Toma respuestas automáticas para enviar. Antes limpia lo que ya no debe salir y lo que quedó a medias.
create function public.claim_auto_replies(p_limit integer)
returns table (id uuid, auto_rule_id uuid, auto_reply_text text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Un reinicio a mitad del envío: no se sabe si salió, así que no se reintenta.
  update public.post_comments c
  set auto_state = 'verify', auto_error = 'El envío se interrumpió; revisa en la red si salió.'
  where c.auto_state = 'sending' and c.auto_claimed_at < now() - interval '10 minutes';

  -- Lo que ya no debe salir vuelve al flujo normal (sigue 'new' y Telegram avisa).
  update public.post_comments c
  set auto_state = 'cancelled', auto_error = x.reason
  from (
    select q.id, case
      when r.id is null then 'La regla se borró.'
      when not b.auto_replies_enabled then 'Las respuestas automáticas de la marca están apagadas.'
      when not r.enabled then 'La regla está pausada.'
      when q.auto_queued_at < now() - interval '24 hours' then 'Pasaron más de 24 horas sin poder enviarla.'
    end as reason
    from public.post_comments q
    join public.brands b on b.id = q.brand_id
    left join public.comment_rules r on r.id = q.auto_rule_id
    where q.auto_state = 'queued'
  ) x
  where c.id = x.id and x.reason is not null;

  return query
  update public.post_comments c
  set auto_state = 'sending', auto_claimed_at = now()
  where c.id in (
    select q.id
    from public.post_comments q
    join public.social_accounts a on a.id = q.social_account_id
    where q.auto_state = 'queued' and (a.quota_high_until is null or a.quota_high_until < now())
    order by q.auto_queued_at
    limit p_limit
    for update of q skip locked
  )
  returning c.id, c.auto_rule_id, c.auto_reply_text;
end $$;
revoke all on function public.claim_auto_replies(integer) from public, anon, authenticated;
grant execute on function public.claim_auto_replies(integer) to service_role;

-- Cierra un envío. Solo actúa sobre lo que está en 'sending'.
-- sent y answered quedan avisados (Telegram calla); failed y cancelled por la marca siguen sin avisar (Telegram avisa).
create function public.finish_auto_reply(p_comment_id uuid, p_outcome text, p_error text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_rule uuid;
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'verify', 'answered') then
    raise exception 'bad_outcome' using errcode = 'P0001';
  end if;
  update public.post_comments
  set auto_state = case p_outcome when 'sent' then 'sent' when 'retry' then 'queued' when 'failed' then 'failed' when 'verify' then 'verify' else 'cancelled' end,
      auto_error = case when p_outcome in ('failed', 'verify', 'answered') then p_error end,
      auto_claimed_at = null,
      notified_at = case when p_outcome in ('sent', 'answered') then coalesce(notified_at, now()) else notified_at end
  where id = p_comment_id and auto_state = 'sending'
  returning auto_rule_id into v_rule;
  if found and p_outcome = 'sent' and v_rule is not null then
    update public.comment_rules set sent_count = sent_count + 1, last_sent_at = now() where id = v_rule;
  end if;
end $$;
revoke all on function public.finish_auto_reply(uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_auto_reply(uuid, text, text) to service_role;

-- Telegram: lo automático en camino, enviado o por revisar no avisa. Se agrega auto_state al final (para la nota de "falló").
create or replace view public.telegram_pending_comments with (security_invoker = true) as
select *
from (
  select distinct on (a.network, a.external_id, c.external_comment_id)
    c.id,
    a.network::text || ':' || a.external_id || ':' || c.external_comment_id as entity,
    c.commented_at, c.author_name, c.text,
    public.telegram_brands(a.network, a.external_id) as brand,
    a.network::text as network, a.display_name as account, a.external_id,
    p.ad_name,
    c.auto_state
  from public.post_comments c
  join public.social_accounts a on a.id = c.social_account_id
  left join public.comment_posts p on p.social_account_id = c.social_account_id and p.external_post_id = c.external_post_id and p.is_ad
  where c.notified_at is null and not c.is_own
    and (c.auto_state is null or c.auto_state in ('failed', 'cancelled'))
  order by a.network, a.external_id, c.external_comment_id, a.id
) p
where not exists (select 1 from public.notifications_sent n where n.kind = 'comment' and n.entity = p.entity and n.threshold = 0);

-- Bandeja: origen nuevo 'automaticas' (todo lo que pasó por una regla).
create or replace function public.inbox_matching_posts(p_account_ids uuid[], p_status text, p_origin text, p_limit integer)
returns table (external_post_id text)
language sql stable security invoker set search_path = ''
as $$
  select c.external_post_id
  from public.post_comments c
  where c.social_account_id = any (p_account_ids)
    and (p_status = 'todos' or (p_status = 'nuevos' and c.status = 'new' and not c.is_own) or (p_status = 'respondidos' and c.status = 'answered'))
    and case p_origin
      when 'todos' then true
      when 'automaticas' then c.auto_state is not null
      else (p_origin = 'anuncios') = exists (
        select 1 from public.comment_posts p
        where p.social_account_id = c.social_account_id and p.external_post_id = c.external_post_id and p.is_ad
      )
    end
  order by c.commented_at desc
  limit p_limit
$$;
```

Antes de escribirla, comparar la vista con la última versión (`supabase/migrations/20261108000001_ad_comments.sql`, línea 45) por si otra migración la cambió después: `grep -rn "telegram_pending_comments" supabase/migrations`. Copiar la más reciente y solo agregar `c.auto_state` y la línea del `where`.

- [ ] **Paso 4: aplicar, tipos y correr todo `test:db`**

```bash
supabase migration up && pnpm db:types
pnpm test:db
```
Esperado: PASA `auto-replies` y siguen solo las 7 fallas previas (55000). Si `telegram.test.ts` revisa columnas exactas de la vista, ajustar esa prueba para aceptar `auto_state`.

- [ ] **Paso 5: commit**

```bash
git add supabase/migrations/20261204000003_auto_reply_worker.sql packages/db/src/types.ts packages/db/tests/
git commit -m "feat(db): cola de respuestas automáticas para el worker, Telegram y filtro de la Bandeja

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

---

### Tarea 4: paquete `@programador/comments`

**Archivos:**
- Crear: `packages/comments/package.json`, `tsconfig.json`, `vitest.config.ts`, `src/index.ts`, `src/send.ts`
- Mover: `apps/web/src/lib/comments/reply.ts` a `packages/comments/src/reply.ts`
- Mover: `apps/web/src/lib/comments/reply.test.ts` a `packages/comments/tests/reply.test.ts`
- Modificar: `apps/web/src/lib/comments/send.ts`, `apps/web/src/app/(app)/bandeja/actions.ts`, `apps/web/src/app/api/mcp/route.ts`, `apps/web/src/lib/mcp/handler.ts`, `apps/web/src/lib/mcp/server.ts`, `apps/web/src/lib/mcp/handler.int.test.ts`, `apps/web/package.json`, `apps/web/next.config.ts`, `apps/worker/package.json`

- [ ] **Paso 1: crear el paquete y mover sin cambiar nada todavía**

```bash
mkdir -p packages/comments/src packages/comments/tests
git mv apps/web/src/lib/comments/reply.ts packages/comments/src/reply.ts
git mv apps/web/src/lib/comments/reply.test.ts packages/comments/tests/reply.test.ts
sed -i '' "s#from './reply'#from '../src/reply'#" packages/comments/tests/reply.test.ts
```

```json
// packages/comments/package.json
{
  "name": "@programador/comments",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc -p tsconfig.json"
  },
  "dependencies": {
    "@programador/db": "workspace:*",
    "@programador/publishers": "workspace:*"
  },
  "devDependencies": {
    "@types/node": "^22.20.5",
    "vitest": "^2.1.0"
  }
}
```

```json
// packages/comments/tsconfig.json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "lib": ["ES2023"], "types": ["node"] },
  "include": ["src", "tests"]
}
```

```ts
// packages/comments/vitest.config.ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
})
```

```ts
// packages/comments/src/send.ts
import { createZernioClient, sendGraphReply, sendTikTokReply, type GraphClient } from '@programador/publishers'
import type { ReplySender } from './reply'

/**
 * Arma el enviador con los clientes de Graph de quien llama (la web y el worker leen sus propias variables).
 * En TikTok el token guardado es la llave de Zernio y external_id es la cuenta en Zernio.
 */
export function createReplySender({ graph, instagramGraph }: { graph: GraphClient; instagramGraph: GraphClient }): ReplySender {
  return async ({ network, accountExternalId, meta, token, postId, targetId, text, idempotencyKey }) => {
    if (network === 'tiktok') return sendTikTokReply(createZernioClient(token), { accountId: accountExternalId, postId, commentId: targetId, text, idempotencyKey })
    const viaInstagram = network === 'instagram' && (meta as { login?: unknown } | null)?.login === 'instagram'
    return sendGraphReply(viaInstagram ? instagramGraph : graph, network, targetId, text, token)
  }
}
```

```ts
// packages/comments/src/index.ts
export { replyToComment, type ReplyResult, type ReplySender, type ReplySendInput } from './reply'
export { createReplySender } from './send'
```

Si `GraphClient` no sale de `@programador/publishers` (`grep -n "GraphClient" packages/publishers/src/index.ts`), agregar `export type { GraphClient } from './meta/graph'` en ese `index.ts`.

```ts
// apps/web/src/lib/comments/send.ts
import 'server-only'
import { createReplySender, type ReplySender } from '@programador/comments'
import { instagramClient } from '@/lib/instagram'
import { metaClient } from '@/lib/meta'

/** Clientes nuevos por envío: las variables se leen en el servidor al momento. */
export const sendReply: ReplySender = (input) => createReplySender({ graph: metaClient(), instagramGraph: instagramClient() })(input)
```

Cambiar los imports en la web: `@/lib/comments/reply` pasa a `@programador/comments` en `bandeja/actions.ts`, `app/api/mcp/route.ts`, `lib/mcp/handler.ts`, `lib/mcp/server.ts` y `lib/mcp/handler.int.test.ts`. Comprobar:

```bash
grep -rn "comments/reply" apps/web/src   # no debe quedar nada
```

Dependencias:
- En `apps/web/package.json` y `apps/worker/package.json` agregar `"@programador/comments": "workspace:*"` junto a las demás `@programador/*`.
- En `apps/web/next.config.ts` agregar `'@programador/comments'` a `transpilePackages`.

```bash
pnpm install
```

- [ ] **Paso 2: correr las pruebas movidas**

```bash
pnpm --filter @programador/comments test
pnpm --filter @programador/comments typecheck
pnpm --filter @programador/web typecheck
pnpm --filter @programador/web test
```
Esperado: todo PASA igual que antes, sin cambios de lógica.

- [ ] **Paso 3: commit del movimiento**

```bash
git add -A packages/comments apps/web apps/worker/package.json pnpm-lock.yaml packages/publishers/src/index.ts
git commit -m "refactor: replyToComment pasa al paquete @programador/comments

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

- [ ] **Paso 4: escribir las pruebas que fallan para el modo automático** (en `packages/comments/tests/reply.test.ts`)

En el `fakeDb` de la prueba:
- `comment` arranca con `auto_state: null`.
- La reserva devuelve `[{ id: 'c', status: comment.status, auto_state: comment.auto_state }]`.

Luego agregar:

```ts
describe('replyToComment y las respuestas automáticas', () => {
  it('a mano no se responde lo que una regla tiene en cola o enviando', async () => {
    for (const auto_state of ['queued', 'sending']) {
      const fake = fakeDb({ comment: { auto_state } })
      const s = send()
      expect(await reply(fake, s)).toEqual({ ok: false, error: 'Una regla automática lo está respondiendo.' })
      expect(s).not.toHaveBeenCalled()
      expect(fake.log).toEqual(['claim', 'release'])
    }
  })

  it('el worker envía con userId null y deja la respuesta propia marcada con la regla', async () => {
    const fake = fakeDb({ comment: { auto_state: 'sending' } })
    const s = send()
    const result = await replyToComment({ service: fake.db, send: s, now }, { commentId: 'c', text: 'Te escribimos', userId: null, auto: { ruleId: 'regla' } })
    expect(result).toEqual({ ok: true })
    expect(fake.inserted[0]).toMatchObject({ is_own: true, replied_by: null, auto_rule_id: 'regla' })
    expect(fake.comment).toMatchObject({ status: 'answered', replied_by: null })
  })

  it('el worker no envía si ya no está en sending', async () => {
    const fake = fakeDb({ comment: { auto_state: 'cancelled' } })
    const s = send()
    const result = await replyToComment({ service: fake.db, send: s, now }, { commentId: 'c', text: 'x', userId: null, auto: { ruleId: 'regla' } })
    expect(result.ok).toBe(false)
    expect(s).not.toHaveBeenCalled()
  })

  it('marca para reintentar: límite de Meta, Zernio 429 y otro envío en curso', async () => {
    const rate = await reply(fakeDb(), send(async () => { throw new GraphError('limit', 400, 4) }))
    expect(rate).toMatchObject({ ok: false, retry: true })
    const zernio = await reply(fakeDb({ account: { network: 'tiktok' } }), send(async () => { throw new ZernioError('x', 429, null) }))
    expect(zernio).toMatchObject({ ok: false, retry: true })
    const busy = await reply(fakeDb({ claimed: true }), send())
    expect(busy).toMatchObject({ ok: false, retry: true })
  })
})
```

`GraphError(mensaje, status, código)` y `ZernioError(mensaje, status, código)`, igual que en el resto del archivo. Si `isMetaRateLimit` no reconoce el código 4, usar el código que ya usa la prueba existente de "Meta pidió esperar".

- [ ] **Paso 5: correr y ver que falla**

Correr: `pnpm --filter @programador/comments test`
Esperado: FALLAN las 4 pruebas nuevas.

- [ ] **Paso 6: implementar en `packages/comments/src/reply.ts`**

Cambios exactos:

```ts
const AUTO_BUSY = 'Una regla automática lo está respondiendo.'

export type ReplyResult =
  | { ok: true; warning?: string }
  | { ok: false; error: string; verify?: boolean; alreadyAnswered?: boolean; retry?: boolean }

/**
 * Por acción de una persona (userId) o del worker de respuestas automáticas (userId null y auto).
 * Quien llama ya comprobó que es del equipo o que es el worker.
 */
export async function replyToComment(
  { service, send, now = new Date() }: { service: Db; send: ReplySender; now?: Date },
  { commentId, text: rawText, userId, allowAgain = false, auto }: { commentId: string; text: string; userId: string | null; allowAgain?: boolean; auto?: { ruleId: string | null } },
): Promise<ReplyResult> {
```

- En la reserva: `.select('id, status, auto_state')`.
- Si la reserva no tomó nada: `return { ok: false, retry: true, error: 'Esta respuesta se está enviando o espera revisión; intenta en un par de minutos.' }`.
- Justo después de `const release = ...`, antes de revisar `answered`:

```ts
  const autoState = claimed[0]!.auto_state
  // La Bandeja y Claude no pisan a una regla; el worker solo envía lo que tomó.
  if (auto ? autoState !== 'sending' : autoState === 'queued' || autoState === 'sending') {
    await release()
    return { ok: false, error: auto ? 'La respuesta automática ya no está en cola.' : AUTO_BUSY }
  }
```

- En `catch`:
  - `if (isMetaRateLimit(err)) return { ok: false, retry: true, error: 'Meta pidió esperar por exceso de llamadas. Intenta en unos minutos.' }`
  - `if (err instanceof ZernioError && err.status === 429) return { ok: false, retry: true, error: 'Zernio pidió esperar. Intenta en unos minutos.' }`
- En el upsert de la respuesta propia: `replied_by: userId, auto_rule_id: auto?.ruleId ?? null,`.

- [ ] **Paso 7: correr**

```bash
pnpm --filter @programador/comments test && pnpm --filter @programador/comments typecheck && pnpm --filter @programador/web typecheck
```
Esperado: PASA. La web sigue pasando `userId: user.id` y no cambia.

- [ ] **Paso 8: commit**

```bash
git add packages/comments
git commit -m "feat(comments): replyToComment respeta la cola automática y avisa cuándo reintentar

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

---

### Tarea 5: tarea `auto-replies` del worker

**Archivos:**
- Crear: `apps/worker/src/jobs/auto-replies.ts`, `apps/worker/src/jobs/auto-replies.test.ts`
- Modificar: `apps/worker/src/index.ts`

- [ ] **Paso 1: escribir la prueba que falla**

```ts
// apps/worker/src/jobs/auto-replies.test.ts
import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import type { ReplyResult } from '@programador/comments'
import { outcomeOf, sendAutoReplies, type AutoReply } from './auto-replies'

function fakeDb(rows: { id: string; auto_rule_id: string | null; auto_reply_text: string | null }[]) {
  const finished: { p_comment_id: string; p_outcome: string; p_error: string | null }[] = []
  const db = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'claim_auto_replies') return { data: rows, error: null }
      finished.push(args as (typeof finished)[number])
      return { data: null, error: null }
    }),
  }
  return { db: db as unknown as Db, finished }
}

describe('outcomeOf', () => {
  it('traduce cada resultado', () => {
    expect(outcomeOf({ ok: true })).toBe('sent')
    expect(outcomeOf({ ok: true, warning: 'x' })).toBe('sent')
    expect(outcomeOf({ ok: false, error: 'x', alreadyAnswered: true })).toBe('answered')
    expect(outcomeOf({ ok: false, error: 'x', verify: true })).toBe('verify')
    expect(outcomeOf({ ok: false, error: 'x', retry: true })).toBe('retry')
    expect(outcomeOf({ ok: false, error: 'x' })).toBe('failed')
  })
})

describe('sendAutoReplies', () => {
  it('envía cada uno con su texto y regla, y cierra con el resultado', async () => {
    const fake = fakeDb([{ id: 'a', auto_rule_id: 'r', auto_reply_text: 'Hola' }, { id: 'b', auto_rule_id: 'r', auto_reply_text: 'Hola' }])
    const reply = vi.fn<AutoReply>(async ({ commentId }): Promise<ReplyResult> => (commentId === 'a' ? { ok: true } : { ok: false, error: 'La red rechazó la respuesta: x' }))
    expect(await sendAutoReplies({ db: fake.db, reply })).toBe(1)
    expect(reply).toHaveBeenCalledWith({ commentId: 'a', text: 'Hola', ruleId: 'r' })
    expect(fake.finished).toEqual([
      { p_comment_id: 'a', p_outcome: 'sent', p_error: null },
      { p_comment_id: 'b', p_outcome: 'failed', p_error: 'La red rechazó la respuesta: x' },
    ])
  })

  it('una excepción inesperada queda para revisar y no detiene a los demás; no registra textos', async () => {
    const fake = fakeDb([{ id: 'a', auto_rule_id: 'r', auto_reply_text: 'SECRETO' }, { id: 'b', auto_rule_id: 'r', auto_reply_text: 'Hola' }])
    const log = { error: vi.fn() }
    const reply = vi.fn<AutoReply>(async ({ commentId }) => { if (commentId === 'a') throw new Error('boom'); return { ok: true } })
    await sendAutoReplies({ db: fake.db, reply, log })
    expect(fake.finished.map((f) => f.p_outcome)).toEqual(['verify', 'sent'])
    expect(JSON.stringify(log.error.mock.calls)).not.toContain('SECRETO')
  })

  it('sin texto no envía nada y lo marca fallido', async () => {
    const fake = fakeDb([{ id: 'a', auto_rule_id: 'r', auto_reply_text: null }])
    const reply = vi.fn<AutoReply>()
    await sendAutoReplies({ db: fake.db, reply })
    expect(reply).not.toHaveBeenCalled()
    expect(fake.finished[0]).toMatchObject({ p_outcome: 'failed' })
  })
})
```

- [ ] **Paso 2: correr y ver que falla**

Correr: `pnpm --filter @programador/worker test -- auto-replies`
Esperado: FALLA porque no existe el módulo.

- [ ] **Paso 3: implementar**

```ts
// apps/worker/src/jobs/auto-replies.ts
import type { Db } from '@programador/db'
import type { ReplyResult } from '@programador/comments'

export type AutoReply = (input: { commentId: string; text: string; ruleId: string | null }) => Promise<ReplyResult>
export type AutoOutcome = 'sent' | 'retry' | 'failed' | 'verify' | 'answered'

const INTERRUPTED = 'El envío se interrumpió; revisa en la red si salió.'

export function outcomeOf(result: ReplyResult): AutoOutcome {
  if (result.ok) return 'sent'
  if (result.alreadyAnswered) return 'answered'
  if (result.verify) return 'verify'
  if (result.retry) return 'retry'
  return 'failed'
}

/** Envía lo que las reglas encolaron. Nunca registra textos: solo ids y resultados. */
export async function sendAutoReplies({ db, reply, limit = 10, log = console }: {
  db: Db
  reply: AutoReply
  limit?: number
  log?: Pick<Console, 'error'>
}): Promise<number> {
  const { data, error } = await db.rpc('claim_auto_replies', { p_limit: limit })
  if (error) throw error
  let sent = 0
  for (const c of data ?? []) {
    let result: ReplyResult
    if (!c.auto_reply_text) {
      result = { ok: false, error: 'La regla no tenía texto para responder.' }
    } else {
      try {
        result = await reply({ commentId: c.id, text: c.auto_reply_text, ruleId: c.auto_rule_id })
      } catch (err) {
        // No sabemos en qué punto falló: se pide revisar en vez de arriesgar una respuesta doble.
        log.error('[auto-replies] error inesperado en', c.id, err instanceof Error ? err.name : 'desconocido')
        result = { ok: false, verify: true, error: INTERRUPTED }
      }
    }
    const outcome = outcomeOf(result)
    const { error: finishError } = await db.rpc('finish_auto_reply', { p_comment_id: c.id, p_outcome: outcome, p_error: result.ok ? null : result.error })
    if (finishError) log.error('[auto-replies] no se pudo cerrar', c.id, finishError.message)
    if (outcome === 'sent') sent++
  }
  return sent
}
```

- [ ] **Paso 4: conectar en `apps/worker/src/index.ts`**

Imports:

```ts
import { createReplySender, replyToComment } from '@programador/comments'
import { sendAutoReplies, type AutoReply } from './jobs/auto-replies'
```

Después de `const commentReaders = ...`:

```ts
const sendReply = createReplySender({ graph, instagramGraph })
const autoReply: AutoReply = ({ commentId, text, ruleId }) =>
  replyToComment({ service: db, send: sendReply }, { commentId, text, userId: null, auto: { ruleId } })
```

En la lista de tareas, después de `sync-comments`:

```ts
    // Cada vuelta y en segundo plano: lo que una regla encoló sale en el siguiente minuto.
    { name: 'auto-replies', run: watched('Respuestas automáticas', inBackground('auto-replies', async () => { await sendAutoReplies({ db, reply: autoReply }) })) },
```

- [ ] **Paso 5: correr**

```bash
pnpm --filter @programador/worker test && pnpm --filter @programador/worker typecheck
```
Esperado: PASA.

- [ ] **Paso 6: commit**

```bash
git add apps/worker/src
git commit -m "feat(worker): enviar respuestas automáticas encoladas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

---

### Tarea 6: Telegram y reporte semanal

**Archivos:**
- Modificar: `apps/worker/src/jobs/notify-telegram.ts`, `notify-telegram.test.ts`
- Modificar: `apps/worker/src/jobs/weekly-report.ts`, `weekly-report-format.ts`, `weekly-report-format.test.ts`

- [ ] **Paso 1: escribir las pruebas que fallan**

En `notify-telegram.test.ts`, siguiendo la prueba existente de un comentario suelto (copiar su preparación y cambiar solo la fila):

```ts
  it('avisa que la respuesta automática falló; lo cancelado avisa como siempre', async () => {
    const { db } = fakeDb({ comments: [comment('c1', 'a', { auto_state: 'failed' }), comment('c2', 'a', { auto_state: 'cancelled' })] })
    const telegram = telegramOk()
    await run(db, telegram)
    expect(telegram.sent[0]).toContain('⚠️ La respuesta automática falló; respóndelo desde la Bandeja.')
    expect(telegram.sent[1]).not.toContain('automática')
  })
```

Va en el `describe` de comentarios, junto a "comentario: autor, texto y enlace a la bandeja". Si el ayudante `comment(...)` no acepta `auto_state`, agregarlo a su tipo con valor por omisión `null`.

En `weekly-report-format.test.ts`, con el `BrandWeek` base que ya usa el archivo:

```ts
  it('cuenta respuestas automáticas', () => {
    expect(formatReport({ ...base, autoReplies: 7 })).toContain('🤖 7 respuestas automáticas')
    expect(formatReport({ ...base, autoReplies: 1 })).toContain('🤖 1 respuesta automática')
    expect(formatReport({ ...base, autoReplies: 0 })).not.toContain('automátic')
  })
```

- [ ] **Paso 2: correr y ver que falla**

Correr: `pnpm --filter @programador/worker test -- notify-telegram weekly-report-format`
Esperado: FALLAN las dos.

- [ ] **Paso 3: implementar**

En `notify-telegram.ts`, en el aviso de un comentario suelto (dentro de `for (const c of group)`), agregar después de la línea del anuncio:

```ts
c.auto_state === 'failed' && '⚠️ La respuesta automática falló; respóndelo desde la Bandeja.',
```

En `weekly-report-format.ts`:
- Agregar a `BrandWeek`: `/** Respuestas que salieron solas en la semana. */ autoReplies: number`.
- En `formatReport`, justo después del bloque de publicado, vistas e interacciones (antes de "Seguidores"):

```ts
  if (w.autoReplies > 0) out.push(`🤖 ${w.autoReplies} ${w.autoReplies === 1 ? 'respuesta automática' : 'respuestas automáticas'}`)
```

En `weekly-report.ts`, dentro de `collectBrandWeek`, agregar al `Promise.all` (y al arreglo de errores):

```ts
    db.from('post_comments').select('id', { count: 'exact', head: true })
      .eq('brand_id', brand.id).eq('auto_state', 'sent').gte('replied_at', startIso).lt('replied_at', nextIso),
```

Devolver `autoReplies: autoSent.count ?? 0` en el objeto final. Actualizar cualquier `BrandWeek` de prueba que TypeScript marque, agregando `autoReplies: 0`.

- [ ] **Paso 4: correr**

```bash
pnpm --filter @programador/worker test && pnpm --filter @programador/worker typecheck
```
Esperado: PASA.

- [ ] **Paso 5: commit**

```bash
git add apps/worker/src
git commit -m "feat(worker): Telegram avisa si la respuesta automática falla; el reporte semanal las cuenta

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

---

### Tarea 7: funciones puras y acciones del panel

**Archivos:**
- Crear: `apps/web/src/lib/comments/rules.ts`, `apps/web/src/lib/comments/rules.test.ts`
- Crear: `apps/web/src/app/(app)/brands/[id]/auto-reply-actions.ts`

- [ ] **Paso 1: escribir las pruebas que fallan**

```ts
// apps/web/src/lib/comments/rules.test.ts
import { describe, expect, it } from 'vitest'
import { autoStateLabel, parseWordList, ruleErrorMessage, ruleInput, shortestLimit, testResultText } from './rules'

describe('parseWordList', () => {
  it('separa por comas y renglones, sin vacíos ni repetidos', () => {
    expect(parseWordList('precio, Precio\n cuánto cuesta ,, \ninfo')).toEqual(['precio', 'cuánto cuesta', 'info'])
  })
})

describe('shortestLimit', () => {
  it('usa las redes elegidas, o las de la marca, o Instagram', () => {
    expect(shortestLimit(['facebook'], ['tiktok'])).toBe(8000)
    expect(shortestLimit(null, ['instagram', 'tiktok'])).toBe(150)
    expect(shortestLimit(null, [])).toBe(2200)
  })
})

describe('ruleInput', () => {
  const form = (entries: [string, string][]) => { const f = new FormData(); for (const [k, v] of entries) f.append(k, v); return f }
  it('lee el formulario del editor', () => {
    const parsed = ruleInput(form([
      ['name', ' Precio '], ['keywords', 'precio, cuánto cuesta'], ['reply', 'Hola {nombre}'], ['reply', ''], ['reply', 'Te escribimos'],
      ['network', 'instagram'], ['origin', 'anuncios'], ['post_key', 'acc|p1'], ['max_length', '80'],
    ]))
    expect(parsed).toEqual({ ok: true, value: { name: 'Precio', keywords: ['precio', 'cuánto cuesta'], replies: ['Hola {nombre}', 'Te escribimos'], networks: ['instagram'], origin: 'anuncios', post_keys: ['acc|p1'], max_length: 80 } })
  })
  it('sin redes ni publicaciones es "todas"; sin largo es sin límite', () => {
    const parsed = ruleInput(form([['name', 'x'], ['keywords', 'info'], ['reply', 'Hola'], ['origin', 'todos'], ['max_length', '']]))
    expect(parsed).toMatchObject({ ok: true, value: { networks: null, post_keys: null, max_length: null } })
  })
  it('explica lo que falta', () => {
    expect(ruleInput(form([['name', ''], ['keywords', 'info'], ['reply', 'Hola']]))).toEqual({ ok: false, error: 'Ponle nombre a la regla.' })
    expect(ruleInput(form([['name', 'x'], ['keywords', ''], ['reply', 'Hola']]))).toEqual({ ok: false, error: 'Agrega al menos una palabra clave.' })
    expect(ruleInput(form([['name', 'x'], ['keywords', 'info'], ['reply', ' ']]))).toEqual({ ok: false, error: 'Escribe al menos una respuesta.' })
  })
})

describe('ruleErrorMessage', () => {
  it('traduce los errores de la base', () => {
    expect(ruleErrorMessage('rule_reply_too_long:150')).toBe('Una respuesta pasa de 150 caracteres, el límite de la red más corta de esta regla.')
    expect(ruleErrorMessage('rule_no_keywords')).toBe('Las palabras clave deben tener letras o números.')
    expect(ruleErrorMessage('otro')).toBe('No se pudo guardar la regla.')
  })
})

describe('autoStateLabel', () => {
  it('dice qué pasa con la respuesta automática', () => {
    expect(autoStateLabel({ state: 'sent', ruleName: 'Precio', error: null })).toEqual({ tone: 'success', text: 'Respondido · automático (Precio)' })
    expect(autoStateLabel({ state: 'queued', ruleName: null, error: null })).toEqual({ tone: 'info', text: 'Respuesta automática en camino' })
    expect(autoStateLabel({ state: 'sending', ruleName: null, error: null })).toEqual({ tone: 'info', text: 'Respuesta automática en camino' })
    expect(autoStateLabel({ state: 'failed', ruleName: 'x', error: 'La red rechazó' })).toEqual({ tone: 'danger', text: 'La respuesta automática falló: La red rechazó' })
    expect(autoStateLabel({ state: 'verify', ruleName: 'x', error: null })).toEqual({ tone: 'active', text: 'Revisa en la red si salió la respuesta automática' })
    expect(autoStateLabel({ state: 'cancelled', ruleName: 'x', error: 'La regla está pausada.' })).toEqual({ tone: 'neutral', text: 'Respuesta automática cancelada: La regla está pausada.' })
    expect(autoStateLabel({ state: null, ruleName: null, error: null })).toBeNull()
  })
})

describe('testResultText', () => {
  it('explica el resultado de la caja de prueba', () => {
    expect(testResultText({ reason: 'match', ruleName: 'Precio', ruleEnabled: true, brandEnabled: true })).toBe('Respondería la regla "Precio".')
    expect(testResultText({ reason: 'match', ruleName: 'Precio', ruleEnabled: false, brandEnabled: false })).toBe('Respondería la regla "Precio" (hoy no sale: la regla está pausada y las respuestas automáticas de la marca están apagadas).')
    expect(testResultText({ reason: 'blocked:estafa', ruleName: null, ruleEnabled: false, brandEnabled: true })).toBe('No se responde: trae "estafa", una palabra que bloquea.')
    expect(testResultText({ reason: 'no_match', ruleName: null, ruleEnabled: false, brandEnabled: true })).toBe('Ninguna regla aplica: llegaría a la Bandeja como siempre.')
  })
})
```

- [ ] **Paso 2: correr y ver que falla**

Correr: `pnpm --filter @programador/web test -- rules`
Esperado: FALLA porque no existe el módulo.

- [ ] **Paso 3: implementar**

```ts
// apps/web/src/lib/comments/rules.ts
import { COMMENT_TEXT_LIMIT } from '@programador/publishers/rules'
import type { Tone } from '@/lib/ui/tone'

export type AutoState = 'queued' | 'sending' | 'sent' | 'failed' | 'cancelled' | 'verify'
export type RuleOrigin = 'todos' | 'organico' | 'anuncios'
export const RULE_NETWORKS = ['instagram', 'facebook', 'tiktok'] as const
export type RuleNetwork = (typeof RULE_NETWORKS)[number]
export const RULE_ORIGINS: { id: RuleOrigin; label: string }[] = [
  { id: 'todos', label: 'Todo' },
  { id: 'organico', label: 'Orgánico' },
  { id: 'anuncios', label: 'Anuncios' },
]
export const MAX_REPLIES = 5

export interface RuleValue {
  name: string
  keywords: string[]
  replies: string[]
  networks: RuleNetwork[] | null
  origin: RuleOrigin
  post_keys: string[] | null
  max_length: number | null
}

/** Separa por comas y renglones. La base normaliza (minúsculas, sin acentos); aquí solo se limpia. */
export function parseWordList(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(/[,\n]/)) {
    const word = part.trim().replace(/\s+/g, ' ')
    const key = word.toLowerCase()
    if (!word || seen.has(key)) continue
    seen.add(key)
    out.push(word)
  }
  return out
}

/** El límite más corto entre las redes elegidas (o las de la marca si son todas). */
export function shortestLimit(networks: readonly string[] | null, brandNetworks: readonly string[]): number {
  const list = (networks ?? brandNetworks).filter((n): n is RuleNetwork => (RULE_NETWORKS as readonly string[]).includes(n))
  if (!list.length) return COMMENT_TEXT_LIMIT.instagram
  return Math.min(...list.map((n) => COMMENT_TEXT_LIMIT[n]))
}

export function ruleInput(form: FormData): { ok: true; value: RuleValue } | { ok: false; error: string } {
  const name = String(form.get('name') ?? '').trim()
  if (!name) return { ok: false, error: 'Ponle nombre a la regla.' }
  if (name.length > 80) return { ok: false, error: 'El nombre es de máximo 80 caracteres.' }
  const keywords = parseWordList(String(form.get('keywords') ?? ''))
  if (!keywords.length) return { ok: false, error: 'Agrega al menos una palabra clave.' }
  if (keywords.length > 30) return { ok: false, error: 'Son máximo 30 palabras clave.' }
  const replies = form.getAll('reply').map((r) => String(r).trim()).filter(Boolean)
  if (!replies.length) return { ok: false, error: 'Escribe al menos una respuesta.' }
  if (replies.length > MAX_REPLIES) return { ok: false, error: `Son máximo ${MAX_REPLIES} respuestas.` }
  const networks = form.getAll('network').map(String).filter((n): n is RuleNetwork => (RULE_NETWORKS as readonly string[]).includes(n))
  const originRaw = String(form.get('origin') ?? 'todos')
  const origin: RuleOrigin = originRaw === 'organico' || originRaw === 'anuncios' ? originRaw : 'todos'
  const postKeys = form.getAll('post_key').map(String).filter((k) => k.includes('|'))
  const maxRaw = String(form.get('max_length') ?? '').trim()
  const maxLength = maxRaw ? Number.parseInt(maxRaw, 10) : null
  if (maxLength !== null && (!Number.isFinite(maxLength) || maxLength < 1 || maxLength > 8000)) return { ok: false, error: 'El largo máximo va de 1 a 8000.' }
  return {
    ok: true,
    value: {
      name, keywords, replies,
      networks: networks.length ? networks : null,
      origin,
      post_keys: postKeys.length ? postKeys.slice(0, 50) : null,
      max_length: maxLength,
    },
  }
}

export function ruleErrorMessage(message: string | undefined): string {
  const tooLong = message?.match(/^rule_reply_too_long:(\d+)$/)
  if (tooLong) return `Una respuesta pasa de ${tooLong[1]} caracteres, el límite de la red más corta de esta regla.`
  if (message === 'rule_no_keywords') return 'Las palabras clave deben tener letras o números.'
  if (message === 'rule_no_replies') return 'Escribe al menos una respuesta.'
  return 'No se pudo guardar la regla.'
}

export function autoStateLabel({ state, ruleName, error }: { state: AutoState | null; ruleName: string | null; error: string | null }): { tone: Tone; text: string } | null {
  switch (state) {
    case 'sent': return { tone: 'success', text: `Respondido · automático${ruleName ? ` (${ruleName})` : ''}` }
    case 'queued':
    case 'sending': return { tone: 'info', text: 'Respuesta automática en camino' }
    case 'failed': return { tone: 'danger', text: `La respuesta automática falló${error ? `: ${error}` : ''}` }
    case 'verify': return { tone: 'active', text: 'Revisa en la red si salió la respuesta automática' }
    case 'cancelled': return { tone: 'neutral', text: `Respuesta automática cancelada${error ? `: ${error}` : ''}` }
    default: return null
  }
}

export function testResultText({ reason, ruleName, ruleEnabled, brandEnabled }: { reason: string; ruleName: string | null; ruleEnabled: boolean; brandEnabled: boolean }): string {
  if (reason === 'match') {
    const why = [!ruleEnabled && 'la regla está pausada', !brandEnabled && 'las respuestas automáticas de la marca están apagadas'].filter(Boolean)
    return `Respondería la regla "${ruleName ?? ''}"${why.length ? ` (hoy no sale: ${why.join(' y ')})` : ''}.`
  }
  if (reason.startsWith('blocked:')) return `No se responde: trae "${reason.slice(8)}", una palabra que bloquea.`
  return 'Ninguna regla aplica: llegaría a la Bandeja como siempre.'
}
```

- [ ] **Paso 4: acciones del servidor**

```ts
// apps/web/src/app/(app)/brands/[id]/auto-reply-actions.ts
'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { parseWordList, ruleErrorMessage, ruleInput, testResultText } from '@/lib/comments/rules'
import { createClient } from '@/lib/supabase/server'

export type RuleFormState = { error?: string }
const page = (brandId: string) => `/brands/${brandId}`
const refresh = (brandId: string) => revalidatePath(page(brandId))

export async function setAutoReplies(brandId: string, enabled: boolean): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('brands').update({ auto_replies_enabled: enabled }).eq('id', brandId).select('id')
  if (error || !data?.length) return { error: 'No se pudo cambiar el interruptor.' }
  refresh(brandId)
  return {}
}

export async function saveBlockWords(brandId: string, _prev: { error?: string; saved?: boolean }, form: FormData): Promise<{ error?: string; saved?: boolean }> {
  const words = parseWordList(String(form.get('block_words') ?? ''))
  if (words.length > 100) return { error: 'Son máximo 100 palabras que bloquean.' }
  const supabase = await createClient()
  const { data, error } = await supabase.from('brands').update({ auto_reply_block_words: words }).eq('id', brandId).select('id')
  if (error || !data?.length) return { error: 'No se pudieron guardar las palabras.' }
  refresh(brandId)
  return { saved: true }
}

export async function saveRule(brandId: string, ruleId: string | null, _prev: RuleFormState, form: FormData): Promise<RuleFormState> {
  const parsed = ruleInput(form)
  if (!parsed.ok) return { error: parsed.error }
  const supabase = await createClient()
  const { error } = ruleId
    ? await supabase.from('comment_rules').update(parsed.value).eq('id', ruleId).eq('brand_id', brandId)
    : await supabase.from('comment_rules').insert({ ...parsed.value, brand_id: brandId })
  if (error) return { error: ruleErrorMessage(error.message) }
  refresh(brandId)
  redirect(`${page(brandId)}#respuestas`)
}

export async function setRuleEnabled(brandId: string, ruleId: string, enabled: boolean): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.from('comment_rules').update({ enabled }).eq('id', ruleId).eq('brand_id', brandId)
  if (error) return { error: 'No se pudo cambiar la regla.' }
  refresh(brandId)
  return {}
}

export async function moveRule(brandId: string, ruleId: string, up: boolean): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('move_comment_rule', { p_rule_id: ruleId, p_up: up })
  if (error) return { error: 'No se pudo mover la regla.' }
  refresh(brandId)
  return {}
}

export async function deleteRule(brandId: string, ruleId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.from('comment_rules').delete().eq('id', ruleId).eq('brand_id', brandId)
  if (error) return { error: 'No se pudo borrar la regla.' }
  refresh(brandId)
  return {}
}

export type TestState = { result?: string; reply?: string; error?: string }

/** Caja de prueba: no envía nada. Usa la misma función que el disparador, en modo vista previa. */
export async function testRule(brandId: string, _prev: TestState, form: FormData): Promise<TestState> {
  const text = String(form.get('text') ?? '').trim()
  if (!text) return { error: 'Pega un comentario para probar.' }
  const network = String(form.get('network') ?? 'instagram')
  const isAd = form.get('origin') === 'anuncios'
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('match_comment_rule', {
    p_brand_id: brandId, p_network: network, p_is_ad: isAd, p_post_key: '', p_text: text, p_at: new Date().toISOString(), p_preview: true,
  })
  if (error || !data?.[0]) return { error: 'No se pudo probar.' }
  const { rule_id: ruleId, reason } = data[0]
  const [{ data: rule }, { data: brand }] = await Promise.all([
    ruleId ? supabase.from('comment_rules').select('name, enabled, replies, next_reply').eq('id', ruleId).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('brands').select('auto_replies_enabled').eq('id', brandId).maybeSingle(),
  ])
  const result = testResultText({ reason, ruleName: rule?.name ?? null, ruleEnabled: rule?.enabled ?? false, brandEnabled: brand?.auto_replies_enabled ?? false })
  const reply = rule ? rule.replies[rule.next_reply % rule.replies.length]!.replaceAll('{nombre}', 'Ana').replace(/[ \t]{2,}/g, ' ').trim() : undefined
  return { result, reply }
}
```

La caja de prueba pasa `p_post_key: ''`, así que las reglas con "publicaciones específicas" nunca aplican en la prueba. El panel lo dice debajo de la caja: "Las reglas de publicaciones específicas solo se prueban con comentarios reales."

- [ ] **Paso 5: correr**

```bash
pnpm --filter @programador/web test -- rules && pnpm --filter @programador/web typecheck
```
Esperado: PASA.

- [ ] **Paso 6: commit**

```bash
git add apps/web/src/lib/comments/rules.ts apps/web/src/lib/comments/rules.test.ts "apps/web/src/app/(app)/brands/[id]/auto-reply-actions.ts"
git commit -m "feat(web): reglas de respuesta automática: validación, etiquetas y acciones

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

---

### Tarea 8: sección "Respuestas automáticas" y editor de regla

**Archivos:**
- Crear: `apps/web/src/app/(app)/brands/[id]/auto-replies.tsx` (servidor), `auto-replies-settings.tsx`, `rule-row-actions.tsx`, `rule-tester.tsx` (cliente)
- Crear: `apps/web/src/app/(app)/brands/[id]/respuestas/rule-form.tsx` (cliente), `respuestas/nueva/page.tsx`, `respuestas/[ruleId]/page.tsx`
- Modificar: `apps/web/src/app/(app)/brands/[id]/page.tsx`

Usar solo componentes que ya existen en `@/components/ui` (`Badge`, `Button`, `ButtonLink`, `Card`, `EmptyState`, `Notice`, `Textarea`, `Segmented`, `ListRow`). Antes de usar uno, revisar sus props con `grep -n "export function <Nombre>" -A8 apps/web/src/components/ui/*.tsx`. Para el interruptor y las casillas usar `<input type="checkbox">` con las mismas clases que el formulario de marca (`brand-form.tsx`).

- [ ] **Paso 1: sección en la página de la marca**

`auto-replies.tsx` es un componente de servidor. Recibe `brandId` y lee con `createClient()`:
- `brands` (`auto_replies_enabled`, `auto_reply_block_words`).
- `comment_rules` de la marca, ordenadas por `position` y `created_at`.
- Las redes de `social_accounts` de la marca, para `shortestLimit`.

Muestra:
- **Cabecera:** `<h2 className="text-section text-fg">Respuestas automáticas</h2>`, con el texto: "Responden solas los comentarios nuevos que traen ciertas palabras. Lo demás llega a la Bandeja como siempre."
- **Ajustes** (`<AutoRepliesSettings brandId enabled blockWords />`, cliente):
  - Una casilla "Encendidas para esta marca", que llama a `setAutoReplies` con `useTransition`.
  - Un formulario `useActionState(saveBlockWords.bind(null, brandId))` con un `Textarea name="block_words"` (las palabras unidas con `, `).
  - El botón "Guardar palabras" y la ayuda: "Si un comentario trae alguna de estas, no se responde solo y llega a la Bandeja."
- **Lista de reglas** (una `Card` por regla):
  - Nombre, `Badge` "Activa" o "Pausada" y las palabras clave (hasta 6, luego "+N").
  - Una línea con "N respuestas enviadas · última hace X" (`timeAgo` de `@/lib/stats/summary`, o "Sin respuestas todavía").
  - Las redes y el origen.
  - `<RuleRowActions brandId ruleId enabled first last />`: subir, bajar, activar o pausar, "Editar" (`ButtonLink` a `/brands/${brandId}/respuestas/${id}`) y "Borrar", que pide `confirm('¿Borrar la regla "…"?')` y luego llama a `deleteRule`.
- **Sin reglas:** `EmptyState` con "Todavía no hay reglas".
- El botón `ButtonLink` "Nueva regla" a `/brands/${brandId}/respuestas/nueva`.
- **Caja de prueba** (`<RuleTester brandId networks />`, cliente): `useActionState(testRule.bind(null, brandId))` con:
  - Un `Textarea name="text"`.
  - Un `select name="network"` con las redes de la marca entre instagram, facebook y tiktok.
  - Un `select name="origin"` (Orgánico o Anuncio).
  - El botón "Probar".
  - El resultado en un `Notice`, y si hay `reply`, debajo: "Respondería: …" (como texto, nunca HTML).
  - La nota de publicaciones específicas de la tarea 7.

En `page.tsx` de la marca, insertar después de la sección "Guía de voz":

```tsx
      <section id="respuestas" className="scroll-mt-4 space-y-3">
        <AutoReplies brandId={brand.id} />
      </section>
```

con `import { AutoReplies } from './auto-replies'`. Usar el nombre real de la variable de la marca en esa página.

- [ ] **Paso 2: editor de regla**

`respuestas/rule-form.tsx` (cliente) recibe `brandId`, `rule` (o `null`), `brandNetworks` y `posts` (`{ key, label }[]`). Usa `useActionState(saveRule.bind(null, brandId, rule?.id ?? null), {})` y tiene estos campos:
- **Nombre:** `input name="name"`.
- **Palabras clave:** `Textarea name="keywords"` (las de la regla unidas con `, `), con la ayuda "Separadas por comas. Cuenta la palabra completa sin importar mayúsculas ni acentos: 'info' no responde a 'información'."
- **Respuestas:** de 1 a 5 `Textarea name="reply"`, con el botón "Agregar otra" (estado local). Debajo de cada una, un contador `n / límite`, donde el límite es `shortestLimit(redesMarcadas, brandNetworks)` y se recalcula al marcar redes. El contador va en rojo si se pasa. La ayuda: "Si pones varias, se turnan. {nombre} se cambia por el nombre de quien comentó."
- **Redes:** casillas `name="network"` (instagram, facebook, tiktok, solo las que tiene la marca), con la ayuda "Ninguna marcada = todas".
- **Origen:** `select name="origin"` con `RULE_ORIGINS`.
- **Publicaciones específicas:** casillas `name="post_key"` con `posts`, con la ayuda "Ninguna marcada = todas".
- **Largo máximo del comentario:** `input type="number" name="max_length"`, con la ayuda "Vacío = sin límite. Sirve para responder solo comentarios cortos como 'precio'."
- **Botones:** "Guardar" y "Cancelar" (`ButtonLink` a `/brands/${brandId}#respuestas`).
- El error en un `Notice`.

Las reglas nuevas se guardan pausadas; mostrar arriba: "Se guarda pausada; actívala desde la lista."

`respuestas/nueva/page.tsx` y `respuestas/[ruleId]/page.tsx` son de servidor. Leen:
- La marca (`notFound()` si no existe).
- La regla (`notFound()` si no existe o es de otra marca).
- Las redes de la marca.
- Las publicaciones: `comment_posts` con `brand_id = id`, ordenadas por `published_at desc`, límite 30, con `social_account_id, external_post_id, caption, is_ad, published_at`. Cada una con `key = social_account_id|external_post_id` y `label` = primera línea del caption (45 caracteres), más "· anuncio" si aplica, más la fecha corta.

Arriba, `PageHeader` con "Nueva regla" o "Editar regla" y el regreso a la marca.

- [ ] **Paso 3: revisar tipos y pruebas**

```bash
pnpm --filter @programador/web typecheck && pnpm --filter @programador/web test
```
Esperado: PASA.

- [ ] **Paso 4: probar en local en el navegador**

Abrir el panel local (`preview_start` con la configuración del panel en `.claude/launch.json`, o la que use el repo) e iniciar sesión por Mailpit. En la marca "AAA prueba papelera":
1. Encender el interruptor, guardar palabras que bloquean ("estafa") y crear la regla "Precio" (palabras `precio, cuánto cuesta`; respuestas `Hola {nombre}, te escribimos por DM` y `¡Gracias {nombre}! Te mandamos info por DM`). Activarla.
2. Crear una segunda regla y comprobar que subir y bajar cambian el orden.
3. Caja de prueba:
   - "¿Cuánto cuesta?" responde con "Precio".
   - "información" no aplica.
   - "precio estafa" queda bloqueado.
4. Con una red TikTok en la marca, el contador de una respuesta de 200 caracteres sale en rojo y guardar muestra el error de 150.
5. Revisar la consola sin errores y tomar una captura de la sección.

- [ ] **Paso 5: commit**

```bash
git add "apps/web/src/app/(app)/brands/[id]"
git commit -m "feat(web): sección Respuestas automáticas en la marca, editor de reglas y caja de prueba

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

---

### Tarea 9: Bandeja y Claude

**Archivos:**
- Modificar: `apps/web/src/lib/comments/threads.ts`, `inbox.ts`, `apps/web/src/app/(app)/bandeja/page.tsx`, `comment-actions.tsx`
- Modificar: `apps/web/src/lib/mcp/comments.ts` (+ su prueba), `apps/web/src/lib/mcp/server.ts`, `apps/web/src/lib/mcp/handler.int.test.ts`

- [ ] **Paso 1: escribir las pruebas que fallan**

En `apps/web/src/lib/mcp/comments.test.ts` (ya existe), agregar:

```ts
// Agregar a los imports del archivo lo que falte: formatComments, replyProblem y parseOriginFilter ('@/lib/comments/threads').
describe('respuestas automáticas en Claude', () => {
  it('prepare_reply rechaza lo que una regla tiene en cola o enviando', () => {
    const base = { isOwn: false, status: 'new', network: 'instagram', accountStatus: 'active', text: 'Hola' }
    expect(replyProblem({ ...base, autoState: 'queued' })).toBe('Una regla automática lo está respondiendo.')
    expect(replyProblem({ ...base, autoState: 'sending' })).toBe('Una regla automática lo está respondiendo.')
    expect(replyProblem({ ...base, autoState: 'failed' })).toBeNull()
  })

  it('list_comments muestra el estado automático', () => {
    const root = { id: 'c1', accountKey: 'instagram:1', socialAccountId: 'a', externalCommentId: 'e', externalPostId: 'p', parentExternalId: null, authorName: 'ana', text: 'precio', commentedAt: '2026-12-04T15:00:00Z', isOwn: false, status: 'answered' as const, autoState: 'sent' as const, autoRuleId: 'r', autoRuleName: 'Precio', autoError: null }
    const text = formatComments({ status: 'todos', threads: [{ root, replies: [], latestAt: root.commentedAt }], accounts: new Map([['instagram:1', { network: 'instagram', name: '@marca', brands: ['Marca'] }]]), posts: new Map(), capped: false })
    expect(text).toContain('Respondido · automático (Precio)')
  })

  it('el filtro de origen acepta automaticas', () => {
    expect(parseOriginFilter('automaticas')).toBe('automaticas')
  })
})
```

En `handler.int.test.ts` (suite de `prepare_reply`), agregar un caso. Crear el comentario con `auto_state: 'queued'` usando `admin` y la misma preparación del caso "prepara la respuesta", y esperar que `prepare_reply` devuelva `'Una regla automática lo está respondiendo.'`.

- [ ] **Paso 2: correr y ver que falla**

Correr: `pnpm --filter @programador/web test -- mcp/comments`
Esperado: FALLA.

- [ ] **Paso 3: implementar**

En `lib/comments/threads.ts`:

```ts
export type OriginFilter = 'todos' | 'organico' | 'anuncios' | 'automaticas'

export const ORIGIN_FILTERS: { id: OriginFilter; label: string }[] = [
  { id: 'todos', label: 'Todo' },
  { id: 'organico', label: 'Orgánico' },
  { id: 'anuncios', label: 'Anuncios' },
  { id: 'automaticas', label: 'Automáticas' },
]

export function parseOriginFilter(value: string | undefined): OriginFilter {
  return value === 'organico' || value === 'anuncios' || value === 'automaticas' ? value : 'todos'
}
```

Agregar a `InboxComment`:

```ts
  autoState: AutoState | null
  autoRuleId: string | null
  autoRuleName: string | null
  autoError: string | null
```

con `import type { AutoState } from './rules'`.

En `lib/comments/inbox.ts`:
- Al select de `post_comments`, agregar `auto_rule_id, auto_state, auto_error, comment_rules(name)`.
- Al mapear, agregar:

```ts
    autoState: (c.auto_state ?? null) as AutoState | null,
    autoRuleId: c.auto_rule_id ?? null,
    autoRuleName: (c.comment_rules as { name: string } | null)?.name ?? null,
    autoError: c.auto_error ?? null,
```

Si PostgREST no sabe qué relación usar porque hay una sola FK hacia `comment_rules`, usar `comment_rules!post_comments_auto_rule_id_fkey(name)`.

En `bandeja/page.tsx`, dentro de `Comment`:
- Después de las etiquetas actuales:

```tsx
        {(() => {
          const auto = autoStateLabel({ state: comment.autoState, ruleName: comment.autoRuleName, error: comment.autoError })
          return auto && <Badge tone={auto.tone} size="xs">{auto.text}</Badge>
        })()}
```

- La etiqueta "De la marca" cambia a `{comment.autoRuleId ? 'De la marca · automática' : 'De la marca'}` (la respuesta propia que guardó el worker lleva la regla).
- Ocultar `CommentActions` cuando `comment.autoState === 'queued' || comment.autoState === 'sending'`.

En `lib/mcp/comments.ts`:
- En `commentLine`, después de agregar el estado:

```ts
  const auto = autoStateLabel({ state: comment.autoState, ruleName: comment.autoRuleName, error: comment.autoError })
  if (auto) parts.push(auto.text)
```

- En `replyProblem`, agregar el parámetro `autoState?: string | null` y esta línea, después de revisar `isOwn`:

```ts
  if (c.autoState === 'queued' || c.autoState === 'sending') return 'Una regla automática lo está respondiendo.'
```

En `server.ts` (`prepare_reply`): agregar `auto_state` al select de `post_comments` y pasar `autoState: comment.auto_state` a `replyProblem`.

Buscar todos los lugares que arman un `InboxComment` (`grep -rn "status: c.status as CommentStatus\|isOwn:" apps/web/src`) y llenar los campos nuevos, incluidas las pruebas de `threads.test.ts`.

- [ ] **Paso 4: correr**

```bash
pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm test:web-int
```
Esperado: PASA.

- [ ] **Paso 5: probar en local**

1. Con la regla de la tarea 8 activa, insertar un comentario de prueba en la base local:
   - Si es SQL, con `psql` a la base local.
   - Si es un script de una vez, con el cliente `admin`.
   - Fila: `status 'new'`, texto "precio?", cuenta Instagram de la marca de prueba.
2. La Bandeja muestra "Respuesta automática en camino" y no ofrece responder.
3. El filtro "Automáticas" lo encuentra.
4. Cambiar la fila a `failed` con `auto_error`: la Bandeja muestra el error y vuelve a ofrecer responder.
5. Cambiarla a `sent` y `answered`: muestra "Respondido · automático (Precio)".
6. No correr el worker contra cuentas reales en local.

- [ ] **Paso 6: commit**

```bash
git add apps/web/src
git commit -m "feat(web): la Bandeja y Claude muestran las respuestas automáticas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
```

---

### Tarea 10: cierre

- [ ] **Paso 1: todas las pruebas**

```bash
pnpm typecheck
pnpm test
pnpm test:db
pnpm test:web-int
```
Esperado: todo PASA, salvo las 7 fallas previas de `test:db` (55000).

- [ ] **Paso 2: corregir el diseño**

En `docs/specs/2026-12-01-respuestas-automaticas.md`:
- Cambiar "Un comentario que ya existía y se vuelve a leer (upsert que actualiza) no pasa por el disparador: solo `insert`." por: "Postgres corre el disparador aunque el upsert termine en conflicto; por eso sale sin hacer nada si el comentario ya existe (una relectura no gasta variante)."
- Agregar a la lista de columnas de `post_comments`: `auto_claimed_at timestamptz` (si se queda más de 10 minutos en `sending`, pasa a `verify`).
- Cambiar "límites de palabra `\m…\M`" por "palabra completa: letras y números, separadas por espacios, después de normalizar".

- [ ] **Paso 3: notas de la bóveda**

Actualizar `~/Documents/Freepi-Knowledge/00-Sistema/Planner.md` con una sección "Respuestas automáticas" que explique:
- Dónde se configuran.
- Cómo cuentan las palabras.
- Qué pasa si fallan.
- Qué no avisa Telegram.

Actualizar `Planner-Tecnico.md` con:
- Las tablas y funciones nuevas.
- La tarea `auto-replies`.
- El paquete `@programador/comments`.
- En "No hacer": no editar `comment_rules.next_reply` ni `sent_count` a mano, y no reintentar a mano un `verify` sin revisar la red.

- [ ] **Paso 4: commit, push y PR**

```bash
git add docs
git commit -m "docs: respuestas automáticas (ajustes al diseño)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git push
gh pr create --title "Respuestas automáticas a comentarios" --body "Reglas por marca con palabras clave y textos fijos; la base encola y el worker envía. Diseño: docs/specs/2026-12-01-respuestas-automaticas.md.

🤖 Generated with [Claude Code](https://claude.com/claude-code)"
```

- [ ] **Paso 5: producción (con la persona)**
1. La persona corre `supabase db push --remote`: tres migraciones.
2. La persona revisa y fusiona el PR, y dice "Despliega"; entonces correr `scripts/deploy.sh 77.42.14.27`.
3. Comprobar que `/` responde 307 y que en los registros del worker aparece `auto-replies` sin errores. Los registros los revisa la persona por ssh.
4. La persona crea **una** regla en **una** marca, la activa y la vigila unos días: Bandeja, Telegram y el conteo de la regla. Nada más se activa hasta que ella lo decida.
5. Actualizar la memoria `programador-redes-produccion.md` con la fecha y el estado.
