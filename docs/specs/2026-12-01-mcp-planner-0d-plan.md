# Etapa 0d: eliminación (papelera y borrar de las redes) — plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** que desde el panel y desde Claude se pueda (1) mandar publicaciones a una papelera y restaurarlas, una o varias a la vez, y (2) eliminar de una o varias redes algo ya publicado, con el worker haciendo la llamada a la red donde hay API y un "ya la borré" manual donde no la hay. Los números de lo eliminado se quedan en Estadísticas con la etiqueta "eliminada".

**Diseño:** `docs/specs/2026-11-18-mcp-planner.md`, sección "Eliminación" y las filas `list_trash`, `trash_draft`, `restore_from_trash`, `prepare_trash` y `prepare_remove_from_network`.

**Arquitectura:**
1. Base: estados `removing` y `removed`; `posts.deleted_at`; funciones `trash_post`, `restore_post`, `purge_post`, `request_target_removal`, `mark_target_removed_manual` y, para el worker, `claim_removals`, `finish_removal` y `purge_trash`. El modo de cada red (API o manual) lo decide la base con `removal_mode(network)`.
2. Redes: `Remover` nuevo en `@programador/publishers` (Facebook e Instagram con `DELETE` de Graph; LinkedIn con `DELETE /rest/posts`). TikTok es manual. Instagram arranca en manual y solo pasa a API después de probarlo en producción (tarea 13).
3. Worker: tarea `remove-targets` en cada vuelta y `purge-trash` una vez al día.
4. Panel: "Mandar a la papelera", "Eliminar de [red]" y "Ya la borré en [red]" en la publicación, selección múltiple en Pendientes y en Calendario, vista `/papelera`, y la etiqueta "eliminada" en Estadísticas.
5. MCP: `list_trash`, `trash_draft`, `restore_from_trash` (sin confirmación) y `prepare_trash` y `prepare_remove_from_network` con `confirm`.

**Stack:** Next.js 15, `@modelcontextprotocol/sdk` 1.32.2, supabase-js 2.118, zod 4, vitest.

**Reglas del repo:**
- Nunca `supabase db reset`. Migraciones en local: `supabase migration up` y luego `pnpm db:types`. En la nube las sube la persona con `supabase db push --remote`, siempre antes de desplegar el código que las usa.
- Nunca `next build` en la Mac. Desplegar solo cuando la persona diga "Despliega".
- Trabajar en la rama `mcp-0d` (desde `main`). `git push` después de cada commit. Mensajes en español que terminan con una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Textos que ve la persona o Claude: en español.
- Errores nuevos de la base con `errcode = 'P0001'` (o `P0002` para "no existe"); nunca 55000.
- `pnpm test:db` ya tiene 7 fallas previas (errcode 55000). Las pruebas nuevas deben pasar; esas 7 no se tocan.
- Nada en producción se borra para probar, salvo la publicación de prueba de la tarea 13, que la persona elige.

**Decisiones de este plan (además del diseño):**
- La papelera solo acepta publicaciones sin nada vivo en una red. Si algún destino está `published`, `trash_post` falla con "Elimínala primero de las redes donde salió". Si está `publishing`, `removing`, `needs_review` o comprometido, falla con "Se está publicando o eliminando". Así la papelera nunca esconde algo que sigue publicado.
- Al mandar a la papelera, todo destino que no esté `removed` queda en `draft` (sin fecha de intento, sin error). Restaurar deja borradores; nunca reprograma.
- Una publicación en la papelera no se edita ni se programa: `assert_post_editable` falla con `post_in_trash`.
- Si un destino publicado no tiene `external_id` (salió sin que supiéramos el id), se trata como manual aunque la red tenga API.
- Marcar "ya la borré" se permite en cualquier red (alguien pudo borrarla a mano en Facebook).
- Errores temporales al borrar se reintentan hasta 3 veces, cada 10 minutos; después el destino regresa a `published` con el error.
- `prepare_trash` acepta de 1 a 20 publicaciones en una sola confirmación, cada una con su huella. Todo o nada.
- `prepare_remove_from_network` usa la huella de la publicación y la lista de destinos. En redes manuales el resumen dice "bórrala tú en la app; confirma cuando ya no esté" y `confirm` la marca como eliminada.

**Fuera de esta etapa:** borrar en YouTube, LinkedIn de empresa (solo perfiles, como hoy), borrar anuncios o pautas, deshacer una eliminación en la red.

---

## Archivos

| Archivo | Responsabilidad |
| --- | --- |
| `supabase/migrations/20261202000001_removal_statuses.sql` (nuevo) | `removing` y `removed` en `target_status` (va sola: un valor nuevo de enum no se puede usar en la misma transacción) |
| `supabase/migrations/20261202000002_trash.sql` (nuevo) | Columnas, `removal_mode`, `assert_post_editable`, funciones de papelera y de eliminación, RPC del worker |
| `supabase/migrations/20261202000003_claude_trash_confirmations.sql` (nuevo) | Acciones `trash` y `remove` en `claude_confirmations`, `prepare_trash_confirmation`, `prepare_remove_confirmation`, `confirm_action` completo |
| `packages/db/src/types.ts` | Regenerado |
| `packages/db/tests/trash.test.ts` (nuevo) | Papelera, eliminación, worker y estadísticas |
| `packages/db/tests/claude-confirmations.test.ts` | Rechazos sin token OAuth de las dos RPC nuevas |
| `packages/publishers/src/meta/graph.ts` | `graph.delete` |
| `packages/publishers/src/linkedin/api.ts` | `client.deletePost` |
| `packages/publishers/src/remove.ts` (nuevo, + test) | `Remover`, `createMetaRemover`, `createLinkedInRemover` |
| `packages/publishers/src/index.ts` | Exporta `remove.ts` |
| `apps/worker/src/jobs/remove-targets.ts` (nuevo, + test) | Tarea `remove-targets` |
| `apps/worker/src/jobs/purge-trash.ts` (nuevo) | Tarea diaria `purge-trash` |
| `apps/worker/src/index.ts` | Conecta las dos tareas |
| `apps/worker/src/cli/eliminar-prueba.ts` (nuevo) | Prueba de borrado en Instagram (tarea 13) |
| `apps/web/src/lib/posts/errors.ts` (+ test) | Mensajes nuevos |
| `apps/web/src/lib/posts/status.ts` | Etiquetas y tonos de `removing` y `removed` |
| `apps/web/src/lib/posts/board.ts` (+ test) | `removing` en "Publicada", `removed` fuera del tablero |
| `apps/web/src/lib/posts/trash.ts` (nuevo, + test) | Operaciones compartidas: `trashPosts`, `restorePost`, `purgePost`, `requestRemoval`, `markRemovedManual`, `readTrash` |
| `apps/web/src/lib/posts/queries.ts`, `lib/posts/days.ts`, `lib/planning/queries.ts`, `app/(app)/hoy/page.tsx` | Excluir lo que está en la papelera |
| `apps/web/src/app/(app)/posts/actions.ts` | `deletePost` se reemplaza por acciones de papelera y eliminación |
| `apps/web/src/app/(app)/posts/[postId]/post-actions.tsx`, `page.tsx` | Botones nuevos |
| `apps/web/src/app/(app)/papelera/page.tsx`, `trash-list.tsx` (nuevos) | Vista Papelera |
| `apps/web/src/app/(app)/sidebar.tsx` | Enlace a Papelera |
| `apps/web/src/components/selection-bar.tsx` (nuevo) | Barra de selección múltiple |
| `apps/web/src/app/(app)/pendientes/page.tsx` y el tablero, `app/(app)/calendar/calendar-grid.tsx` | Selección múltiple |
| `apps/web/src/lib/stats/queries.ts` y `app/(app)/estadisticas/*` | `removed_at` y la etiqueta "eliminada" |
| `apps/web/src/lib/mcp/read.ts` | Excluir la papelera en agenda y pendientes; `deletedAt` en `get_post` y en `readDraftState` |
| `apps/web/src/lib/mcp/trash.ts` (nuevo, + test) | Textos y reglas puras de las herramientas nuevas |
| `apps/web/src/lib/mcp/server.ts` | Herramientas nuevas, ramas de `confirm`, instrucciones |
| `apps/web/src/lib/claude-activity-line.ts` (+ test) | Textos de las herramientas nuevas |
| `apps/web/src/lib/mcp/confirm.int.test.ts`, `handler.int.test.ts` | RPC con token OAuth y flujo por MCP |

---

### Tarea 0: rama

- [ ] **Paso 1:**

```bash
cd ~/Documents/Claude/Projects/programador-redes && git switch main && git pull --ff-only && git switch -c mcp-0d && git push -u origin mcp-0d
```

---

### Tarea 1: estados nuevos

**Archivos:** `supabase/migrations/20261202000001_removal_statuses.sql`

- [ ] **Paso 1: migración**

```sql
-- Etapa 0d. Va sola: un valor nuevo de enum no se puede usar en la misma transacción en que se agrega.
-- removing: el worker la está borrando en la red. removed: ya no está en la red.
alter type public.target_status add value if not exists 'removing';
alter type public.target_status add value if not exists 'removed';
```

- [ ] **Paso 2:** `supabase migration up` (no `db reset`). Esperado: aplica sin error.
- [ ] **Paso 3: commit** `feat(db): estados removing y removed`

---

### Tarea 2: papelera y eliminación en la base

**Archivos:** `supabase/migrations/20261202000002_trash.sql`, `packages/db/tests/trash.test.ts`, `packages/db/src/types.ts`

- [ ] **Paso 1: pruebas que fallan** (`packages/db/tests/trash.test.ts`)

```ts
import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { admin, signedInClient } from './helpers'

type Status = Database['public']['Enums']['target_status']
let member: SupabaseClient<Database>
let outsider: SupabaseClient<Database>
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  outsider = await signedInClient({ allowed: false })
})

/** Una publicación con un destino por red, cada uno en el estado pedido. */
async function setup(targets: { network: 'instagram' | 'facebook' | 'tiktok' | 'linkedin'; status: Status; externalId?: string | null }[]) {
  const { data: brand } = await admin.from('brands').insert({ name: `Papelera ${randomUUID().slice(0, 8)}` }).select('id').single()
  const { data: post } = await admin.from('posts').insert({ brand_id: brand!.id, base_caption: 'x' }).select('id').single()
  const ids: string[] = []
  for (const t of targets) {
    const { data: account } = await admin.from('social_accounts')
      .insert({ brand_id: brand!.id, network: t.network, external_id: randomUUID(), display_name: `@${t.network}` }).select('id').single()
    const externalId = t.externalId === undefined ? (t.status === 'published' ? randomUUID() : null) : t.externalId
    const { data: target, error } = await admin.from('post_targets').insert({
      post_id: post!.id, brand_id: brand!.id, social_account_id: account!.id, format: 'post', status: t.status,
      external_id: externalId, published_at: t.status === 'published' ? new Date().toISOString() : null,
    }).select('id').single()
    if (error) throw error
    ids.push(target!.id)
  }
  return { brandId: brand!.id, postId: post!.id, targetIds: ids }
}
const postRow = async (id: string) => (await admin.from('posts').select('*').eq('id', id).single()).data!
const targetRow = async (id: string) => (await admin.from('post_targets').select('*').eq('id', id).single()).data!

describe('trash_post', () => {
  it('manda a la papelera y deja borradores lo programado, fallido y por aprobar', async () => {
    const { postId, targetIds } = await setup([
      { network: 'instagram', status: 'scheduled' }, { network: 'facebook', status: 'failed' }, { network: 'tiktok', status: 'pending_approval' },
    ])
    const { error } = await member.rpc('trash_post', { p_post_id: postId })
    expect(error).toBeNull()
    expect((await postRow(postId)).deleted_at).not.toBeNull()
    for (const id of targetIds) expect((await targetRow(id)).status).toBe('draft')
  })

  it('con drafts_only rechaza lo programado', async () => {
    const { postId } = await setup([{ network: 'instagram', status: 'scheduled' }])
    const { error } = await member.rpc('trash_post', { p_post_id: postId, p_drafts_only: true })
    expect(error?.message).toContain('post_scheduled')
    expect((await postRow(postId)).deleted_at).toBeNull()
  })

  it('rechaza algo publicado o en curso', async () => {
    const published = await setup([{ network: 'instagram', status: 'published' }, { network: 'facebook', status: 'draft' }])
    expect((await member.rpc('trash_post', { p_post_id: published.postId })).error?.message).toContain('post_has_published')
    const publishing = await setup([{ network: 'instagram', status: 'publishing' }])
    expect((await member.rpc('trash_post', { p_post_id: publishing.postId })).error?.message).toContain('post_in_progress')
  })

  it('rechaza a alguien fuera del equipo', async () => {
    const { postId } = await setup([{ network: 'instagram', status: 'draft' }])
    expect((await outsider.rpc('trash_post', { p_post_id: postId })).error?.message).toContain('not_team_member')
  })

  it('en la papelera no se edita', async () => {
    const { postId } = await setup([{ network: 'instagram', status: 'draft' }])
    await member.rpc('trash_post', { p_post_id: postId })
    const { error } = await member.from('posts').update({ base_caption: 'otro' }).eq('id', postId)
    expect(error?.message).toContain('post_in_trash')
  })
})

describe('restore_post y purge_post', () => {
  it('restaura como borrador', async () => {
    const { postId, targetIds } = await setup([{ network: 'instagram', status: 'scheduled' }])
    await member.rpc('trash_post', { p_post_id: postId })
    expect((await member.rpc('restore_post', { p_post_id: postId })).error).toBeNull()
    expect((await postRow(postId)).deleted_at).toBeNull()
    expect((await targetRow(targetIds[0])).status).toBe('draft')
  })

  it('no restaura ni borra lo que no está en la papelera', async () => {
    const { postId } = await setup([{ network: 'instagram', status: 'draft' }])
    expect((await member.rpc('restore_post', { p_post_id: postId })).error?.message).toContain('post_not_in_trash')
    expect((await member.rpc('purge_post', { p_post_id: postId })).error?.message).toContain('post_not_in_trash')
  })

  it('eliminar ya borra la publicación', async () => {
    const { postId } = await setup([{ network: 'instagram', status: 'draft' }])
    await member.rpc('trash_post', { p_post_id: postId })
    expect((await member.rpc('purge_post', { p_post_id: postId })).error).toBeNull()
    expect((await admin.from('posts').select('id').eq('id', postId)).data).toEqual([])
  })
})

describe('eliminar de una red', () => {
  it('Facebook va por API: queda removing', async () => {
    const { targetIds } = await setup([{ network: 'facebook', status: 'published' }])
    const { data, error } = await member.rpc('request_target_removal', { p_target_id: targetIds[0] })
    expect(error).toBeNull()
    expect((data as { mode: string }).mode).toBe('api')
    expect((await targetRow(targetIds[0])).status).toBe('removing')
  })

  it('TikTok, Instagram (por ahora) y lo que no tiene id son manuales: no cambia nada', async () => {
    const { targetIds } = await setup([
      { network: 'tiktok', status: 'published' }, { network: 'instagram', status: 'published' }, { network: 'facebook', status: 'published', externalId: null },
    ])
    for (const id of targetIds) {
      const { data } = await member.rpc('request_target_removal', { p_target_id: id })
      expect((data as { mode: string }).mode).toBe('manual')
      expect((await targetRow(id)).status).toBe('published')
    }
  })

  it('solo destinos publicados', async () => {
    const { targetIds } = await setup([{ network: 'facebook', status: 'draft' }])
    expect((await member.rpc('request_target_removal', { p_target_id: targetIds[0] })).error?.message).toContain('target_not_published')
  })

  it('marcar a mano: removed, estadística marcada y, si era la última red, a la papelera', async () => {
    const { brandId, postId, targetIds } = await setup([{ network: 'tiktok', status: 'published' }, { network: 'instagram', status: 'published' }])
    const tiktok = await targetRow(targetIds[0])
    await admin.from('post_stats').insert({
      social_account_id: tiktok.social_account_id, brand_id: brandId, external_post_id: tiktok.external_id!, published_at: new Date().toISOString(),
    })
    expect((await member.rpc('mark_target_removed_manual', { p_target_id: targetIds[0] })).error).toBeNull()
    const t = await targetRow(targetIds[0])
    expect([t.status, t.removed_mode]).toEqual(['removed', 'manual'])
    const { data: stat } = await admin.from('post_stats').select('removed_at').eq('external_post_id', tiktok.external_id!).single()
    expect(stat!.removed_at).not.toBeNull()
    expect((await postRow(postId)).deleted_at).toBeNull()
    await member.rpc('mark_target_removed_manual', { p_target_id: targetIds[1] })
    expect((await postRow(postId)).deleted_at).not.toBeNull()
    // Todo eliminado de las redes: no hay qué restaurar.
    expect((await member.rpc('restore_post', { p_post_id: postId })).error?.message).toContain('post_all_removed')
  })
})

describe('worker', () => {
  it('claim_removals y finish_removal: listo, reintento y fallo', async () => {
    const ok = await setup([{ network: 'facebook', status: 'published' }])
    const retry = await setup([{ network: 'facebook', status: 'published' }])
    const failed = await setup([{ network: 'facebook', status: 'published' }])
    for (const s of [ok, retry, failed]) await member.rpc('request_target_removal', { p_target_id: s.targetIds[0] })

    const { data: claimed, error } = await admin.rpc('claim_removals', { p_limit: 50 })
    expect(error).toBeNull()
    const mine = (claimed ?? []).filter((c) => [ok, retry, failed].some((s) => s.targetIds[0] === c.id))
    expect(mine).toHaveLength(3)
    expect(mine.every((c) => c.removal_attempts === 1)).toBe(true)

    await admin.rpc('finish_removal', { p_target_id: ok.targetIds[0], p_outcome: 'removed' })
    await admin.rpc('finish_removal', { p_target_id: retry.targetIds[0], p_outcome: 'retry', p_error: 'Meta tardó', p_retry_sec: 600 })
    await admin.rpc('finish_removal', { p_target_id: failed.targetIds[0], p_outcome: 'failed', p_error: 'No se pudo eliminar de Facebook: x' })

    expect((await targetRow(ok.targetIds[0])).removed_mode).toBe('api')
    expect((await postRow(ok.postId)).deleted_at).not.toBeNull()
    expect((await targetRow(retry.targetIds[0])).status).toBe('removing')
    const f = await targetRow(failed.targetIds[0])
    expect([f.status, f.last_error]).toEqual(['published', 'No se pudo eliminar de Facebook: x'])
    // El reintento no se vuelve a tomar antes de su hora.
    const { data: again } = await admin.rpc('claim_removals', { p_limit: 50 })
    expect((again ?? []).some((c) => c.id === retry.targetIds[0])).toBe(false)
  })

  it('el equipo no puede llamar las funciones del worker', async () => {
    expect((await member.rpc('claim_removals', { p_limit: 1 })).error).not.toBeNull()
  })

  it('purge_trash borra lo viejo y deja las estadísticas', async () => {
    const { brandId, postId, targetIds } = await setup([{ network: 'tiktok', status: 'published' }])
    const t = await targetRow(targetIds[0])
    await admin.from('post_stats').insert({ social_account_id: t.social_account_id, brand_id: brandId, external_post_id: t.external_id!, published_at: new Date().toISOString() })
    await member.rpc('mark_target_removed_manual', { p_target_id: targetIds[0] })
    await admin.from('posts').update({ deleted_at: new Date(Date.now() - 31 * 86400_000).toISOString() }).eq('id', postId)
    const { data: purged, error } = await admin.rpc('purge_trash', { p_days: 30 })
    expect(error).toBeNull()
    expect(purged).toBeGreaterThanOrEqual(1)
    expect((await admin.from('posts').select('id').eq('id', postId)).data).toEqual([])
    expect((await admin.from('post_stats').select('id').eq('external_post_id', t.external_id!)).data).toHaveLength(1)
  })
})
```

- [ ] **Paso 2:** `pnpm test:db -- trash` → falla (no existen las funciones).

- [ ] **Paso 3: migración** (`supabase/migrations/20261202000002_trash.sql`)

```sql
-- Etapa 0d: papelera y eliminar de las redes.
-- La papelera nunca esconde algo que sigue publicado: primero se elimina de las redes.

alter table public.posts
  add column deleted_at timestamptz,
  add column deleted_by uuid references auth.users (id) on delete set null;
create index posts_deleted_idx on public.posts (deleted_at) where deleted_at is not null;

alter table public.post_targets
  add column removed_at timestamptz,
  add column removed_mode text check (removed_mode in ('api', 'manual')),
  add column removal_attempts integer not null default 0,
  add column removal_requested_by uuid references auth.users (id) on delete set null;
create index post_targets_removing_idx on public.post_targets (next_attempt_at) where status = 'removing';

alter table public.post_stats add column removed_at timestamptz;

-- Qué redes se borran desde aquí. Instagram pasa a 'api' cuando se pruebe en producción (otra migración).
create function public.removal_mode(p_network text) returns text
language sql immutable set search_path = ''
as $$
  select case when p_network in ('facebook', 'linkedin') then 'api' else 'manual' end;
$$;

-- Igual que antes, más: lo que está en la papelera no se edita.
create or replace function public.assert_post_editable(p_post_id uuid) returns void
language plpgsql stable set search_path = ''
as $$
begin
  if exists (select 1 from public.posts where id = p_post_id and deleted_at is not null) then
    raise exception 'post_in_trash' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.post_targets
    where post_id = p_post_id and status not in ('draft', 'failed', 'expired', 'paused')
  ) then
    raise exception 'post_not_editable' using errcode = '55000', hint = 'Desprograma la publicación antes de editarla.';
  end if;
end $$;

-- Interna: la usan trash_post y confirm_action. Si ya está en la papelera, no hace nada.
create function public.trash_post_as(p_post_id uuid, p_actor uuid, p_drafts_only boolean default false) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_post public.posts;
begin
  select * into v_post from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.post_targets where post_id = p_post_id for update;
  if v_post.deleted_at is not null then
    return;
  end if;
  if exists (
    select 1 from public.post_targets
    where post_id = p_post_id and (status in ('publishing', 'removing', 'needs_review') or (committed_at is not null and status <> 'removed'))
  ) then
    raise exception 'post_in_progress' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.post_targets where post_id = p_post_id and status = 'published') then
    raise exception 'post_has_published' using errcode = 'P0001';
  end if;
  if p_drafts_only and exists (
    select 1 from public.post_targets where post_id = p_post_id and status in ('scheduled', 'pending_approval')
  ) then
    raise exception 'post_scheduled' using errcode = 'P0001';
  end if;
  update public.post_targets
    set status = 'draft', next_attempt_at = null, attempts = 0, claim_count = 0, lease_token = null,
        retry_requested_at = null, last_error = null, checkpoint = null
    where post_id = p_post_id and status <> 'removed';
  update public.posts
    set deleted_at = now(), deleted_by = p_actor, approved_by = null, approved_at = null
    where id = p_post_id;
end $$;
revoke all on function public.trash_post_as(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.trash_post_as(uuid, uuid, boolean) to service_role;

create function public.trash_post(p_post_id uuid, p_drafts_only boolean default false) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  perform public.trash_post_as(p_post_id, auth.uid(), p_drafts_only);
end $$;
revoke all on function public.trash_post(uuid, boolean) from public, anon;
grant execute on function public.trash_post(uuid, boolean) to authenticated, service_role;

create function public.restore_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_post public.posts;
begin
  perform public.require_team_member();
  select * into v_post from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  if v_post.deleted_at is null then
    raise exception 'post_not_in_trash' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.post_targets where post_id = p_post_id and status <> 'removed') then
    raise exception 'post_all_removed' using errcode = 'P0001';
  end if;
  update public.posts set deleted_at = null, deleted_by = null where id = p_post_id;
end $$;
revoke all on function public.restore_post(uuid) from public, anon;
grant execute on function public.restore_post(uuid) to authenticated, service_role;

-- "Eliminar ya" desde la papelera. post_stats no tiene llave hacia posts: los números se quedan.
create function public.purge_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  perform 1 from public.posts where id = p_post_id and deleted_at is not null for update;
  if not found then
    raise exception 'post_not_in_trash' using errcode = 'P0001';
  end if;
  delete from public.posts where id = p_post_id;
end $$;
revoke all on function public.purge_post(uuid) from public, anon;
grant execute on function public.purge_post(uuid) to authenticated, service_role;

-- Tarea diaria del worker.
create function public.purge_trash(p_days integer) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.posts where deleted_at < now() - make_interval(days => p_days);
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.purge_trash(integer) from public, anon, authenticated;
grant execute on function public.purge_trash(integer) to service_role;

-- Interna: deja el destino como eliminado, marca su estadística y, si ya no queda ninguna red viva, manda la publicación a la papelera.
create function public.mark_target_removed_as(p_target_id uuid, p_actor uuid, p_mode text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.post_targets;
begin
  update public.post_targets
    set status = 'removed', removed_at = now(), removed_mode = p_mode, next_attempt_at = null, last_error = null
    where id = p_target_id
    returning * into t;
  if t.external_id is not null then
    update public.post_stats set removed_at = now()
      where social_account_id = t.social_account_id and external_post_id = t.external_id and removed_at is null;
  end if;
  if not exists (select 1 from public.post_targets where post_id = t.post_id and status <> 'removed') then
    update public.posts set deleted_at = now(), deleted_by = p_actor where id = t.post_id and deleted_at is null;
  end if;
end $$;
revoke all on function public.mark_target_removed_as(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mark_target_removed_as(uuid, uuid, text) to service_role;

-- Interna. Devuelve {target_id, network, mode, permalink}. En modo manual no cambia nada: la persona la borra en la app.
create function public.request_target_removal_as(p_target_id uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t public.post_targets;
  v_network text;
  v_mode text;
begin
  select * into t from public.post_targets where id = p_target_id for update;
  if not found then
    raise exception 'target_not_found' using errcode = 'P0002';
  end if;
  if t.status <> 'published' then
    raise exception 'target_not_published' using errcode = 'P0001';
  end if;
  select network::text into v_network from public.social_accounts where id = t.social_account_id;
  v_mode := case when t.external_id is null then 'manual' else public.removal_mode(v_network) end;
  if v_mode = 'api' then
    update public.post_targets
      set status = 'removing', removal_attempts = 0, next_attempt_at = null, last_error = null, removal_requested_by = p_actor
      where id = p_target_id;
  end if;
  return jsonb_build_object('target_id', t.id, 'network', v_network, 'mode', v_mode, 'permalink', t.permalink);
end $$;
revoke all on function public.request_target_removal_as(uuid, uuid) from public, anon, authenticated;
grant execute on function public.request_target_removal_as(uuid, uuid) to service_role;

create function public.request_target_removal(p_target_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  return public.request_target_removal_as(p_target_id, auth.uid());
end $$;
revoke all on function public.request_target_removal(uuid) from public, anon;
grant execute on function public.request_target_removal(uuid) to authenticated, service_role;

-- "Ya la borré en la app": cualquier red, solo destinos publicados.
create function public.mark_target_removed_manual(p_target_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  perform 1 from public.post_targets where id = p_target_id and status = 'published' for update;
  if not found then
    raise exception 'target_not_published' using errcode = 'P0001';
  end if;
  perform public.mark_target_removed_as(p_target_id, auth.uid(), 'manual');
end $$;
revoke all on function public.mark_target_removed_manual(uuid) from public, anon;
grant execute on function public.mark_target_removed_manual(uuid) to authenticated, service_role;

-- Worker: toma destinos por borrar. El intento se cuenta al tomarlo; next_attempt_at sirve de candado por 5 minutos.
create function public.claim_removals(p_limit integer)
returns table (id uuid, post_id uuid, social_account_id uuid, external_id text, removal_attempts integer)
language plpgsql security definer set search_path = ''
as $$
begin
  return query
  update public.post_targets t
    set next_attempt_at = now() + interval '5 minutes', removal_attempts = t.removal_attempts + 1
    where t.id in (
      select c.id from public.post_targets c
      where c.status = 'removing' and (c.next_attempt_at is null or c.next_attempt_at <= now())
      order by c.next_attempt_at nulls first, c.id
      limit p_limit
      for update skip locked
    )
    returning t.id, t.post_id, t.social_account_id, t.external_id, t.removal_attempts;
end $$;
revoke all on function public.claim_removals(integer) from public, anon, authenticated;
grant execute on function public.claim_removals(integer) to service_role;

-- p_outcome: removed (o ya no existía), retry (temporal) o failed (regresa a publicada con el error).
create function public.finish_removal(p_target_id uuid, p_outcome text, p_error text default null, p_retry_sec integer default 600) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.post_targets;
begin
  select * into t from public.post_targets where id = p_target_id for update;
  if not found or t.status <> 'removing' then
    return;
  end if;
  if p_outcome = 'removed' then
    perform public.mark_target_removed_as(p_target_id, t.removal_requested_by, 'api');
  elsif p_outcome = 'retry' then
    update public.post_targets set next_attempt_at = now() + make_interval(secs => p_retry_sec), last_error = p_error where id = p_target_id;
  elsif p_outcome = 'failed' then
    update public.post_targets set status = 'published', next_attempt_at = null, last_error = p_error where id = p_target_id;
  else
    raise exception 'invalid_outcome' using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.finish_removal(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.finish_removal(uuid, text, text, integer) to service_role;
```

> Nota: `post_targets` tiene la columna `committed_at` desde `20261028000002`. Revisar que `claim_count`, `lease_token` y `retry_requested_at` existen (`20261026000001`); si algún nombre cambió, ajustar el `update` de `trash_post_as`.

- [ ] **Paso 4:** `supabase migration up && pnpm db:types`.
- [ ] **Paso 5:** `pnpm test:db -- trash` → pasa. Luego `pnpm test:db` completo: solo las 7 fallas previas.
- [ ] **Paso 6: commit** `feat(db): papelera y eliminar de las redes`

---

### Tarea 3: confirmaciones de papelera y eliminación

**Archivos:** `supabase/migrations/20261202000003_claude_trash_confirmations.sql`, `packages/db/tests/claude-confirmations.test.ts`, `apps/web/src/lib/mcp/confirm.int.test.ts`

- [ ] **Paso 1: pruebas sin token OAuth** (agregar a `packages/db/tests/claude-confirmations.test.ts`)

```ts
describe('confirmaciones de papelera y eliminación', () => {
  it('rechazan una sesión que no viene de un cliente OAuth', async () => {
    const trash = await member.rpc('prepare_trash_confirmation', { p_items: [{ post_id: postId, fingerprint: 'x' }] })
    expect(trash.error?.message).toContain('oauth_client_required')
    const remove = await member.rpc('prepare_remove_confirmation', { p_post_id: postId, p_expected_fingerprint: 'x', p_target_ids: [randomUUID()] })
    expect(remove.error?.message).toContain('oauth_client_required')
  })
})
```

- [ ] **Paso 2: pruebas con token OAuth** (agregar a `apps/web/src/lib/mcp/confirm.int.test.ts`, con los mismos ayudantes que ya usa ese archivo para crear la marca, la publicación y el cliente con token de Claude). Casos:
  1. `prepare_trash_confirmation` con dos publicaciones (una programada, una borrador) → `confirm_action` devuelve `{action: 'trash', post_ids: [...]}` y las dos quedan con `deleted_at` y destinos en `draft`.
  2. Si una de las dos cambia entre preparar y confirmar (cambiar `base_caption` con `admin`) → `confirmation_stale` y ninguna se va a la papelera.
  3. Lista vacía o con más de 20 → `invalid_items`.
  4. `prepare_remove_confirmation` con un destino de Facebook publicado y uno de TikTok publicado → `confirm_action` devuelve `results` con `mode: 'api'` y `mode: 'manual'`; Facebook queda `removing` y TikTok `removed`.
  5. `prepare_remove_confirmation` con un destino que no es de esa publicación, o que no está publicado → `target_not_published`.

- [ ] **Paso 3: migración**

```sql
-- Etapa 0d: Claude prepara mandar a la papelera (varias a la vez) o eliminar de redes, y la persona confirma.

alter table public.claude_confirmations
  add column items jsonb,
  add column target_ids uuid[];

alter table public.claude_confirmations drop constraint claude_confirmations_action_check;
alter table public.claude_confirmations drop constraint claude_confirmations_target_check;
alter table public.claude_confirmations
  add constraint claude_confirmations_action_check
    check (action in ('schedule', 'publish_now', 'reschedule', 'unschedule', 'approve', 'reply', 'trash', 'remove')),
  add constraint claude_confirmations_target_check check (
    case action
      when 'reply' then comment_id is not null and reply_text is not null and post_id is null and items is null and target_ids is null
      when 'trash' then items is not null and post_id is null and comment_id is null and reply_text is null and target_ids is null
      when 'remove' then post_id is not null and fingerprint is not null and target_ids is not null
        and cardinality(target_ids) between 1 and 10 and comment_id is null and reply_text is null and items is null
      else post_id is not null and fingerprint is not null and comment_id is null and reply_text is null and items is null and target_ids is null
    end
  );

-- p_items: [{post_id, fingerprint}] con 1 a 20 publicaciones. No cambia nada.
create function public.prepare_trash_confirmation(p_items jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_client text := auth.jwt() ->> 'client_id';
  v_item jsonb;
  v_id uuid;
begin
  perform public.require_team_member();
  if v_client is null or v_client = '' then
    raise exception 'oauth_client_required' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'invalid_items' using errcode = 'P0001';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    perform 1 from public.posts where id = (v_item ->> 'post_id')::uuid;
    if not found then
      raise exception 'post_not_found' using errcode = 'P0002';
    end if;
    if public.post_fingerprint((v_item ->> 'post_id')::uuid) is distinct from v_item ->> 'fingerprint' then
      raise exception 'confirmation_stale' using errcode = 'P0001';
    end if;
  end loop;
  delete from public.claude_confirmations where user_id = auth.uid() and created_at < now() - interval '1 day';
  insert into public.claude_confirmations (user_id, client_id, action, items)
    values (auth.uid(), v_client, 'trash', p_items)
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.prepare_trash_confirmation(jsonb) from public, anon;
grant execute on function public.prepare_trash_confirmation(jsonb) to authenticated, service_role;

create function public.prepare_remove_confirmation(p_post_id uuid, p_expected_fingerprint text, p_target_ids uuid[]) returns uuid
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
  if p_target_ids is null or cardinality(p_target_ids) not between 1 and 10 then
    raise exception 'invalid_items' using errcode = 'P0001';
  end if;
  perform 1 from public.posts where id = p_post_id;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  if (select count(*) from public.post_targets where id = any (p_target_ids) and post_id = p_post_id and status = 'published')
     <> cardinality(p_target_ids) then
    raise exception 'target_not_published' using errcode = 'P0001';
  end if;
  if p_expected_fingerprint is null or public.post_fingerprint(p_post_id) is distinct from p_expected_fingerprint then
    raise exception 'confirmation_stale' using errcode = 'P0001';
  end if;
  delete from public.claude_confirmations where user_id = auth.uid() and created_at < now() - interval '1 day';
  insert into public.claude_confirmations (user_id, client_id, action, post_id, fingerprint, target_ids)
    values (auth.uid(), v_client, 'remove', p_post_id, p_expected_fingerprint, p_target_ids)
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.prepare_remove_confirmation(uuid, text, uuid[]) from public, anon;
grant execute on function public.prepare_remove_confirmation(uuid, text, uuid[]) to authenticated, service_role;

-- Igual que en 20261201000001, más las ramas 'trash' y 'remove'.
create or replace function public.confirm_action(p_confirmation_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_client text := auth.jwt() ->> 'client_id';
  c public.claude_confirmations;
  pc public.post_comments;
  v_at timestamptz;
  v_item jsonb;
  v_post uuid;
  v_ids uuid[] := '{}';
  v_target uuid;
  v_results jsonb := '[]'::jsonb;
  v_one jsonb;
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

  if c.action = 'reply' then
    select * into pc from public.post_comments where id = c.comment_id for update;
    if not found then
      raise exception 'comment_not_found' using errcode = 'P0002';
    end if;
    if pc.status = 'answered' then
      raise exception 'comment_answered' using errcode = 'P0001';
    end if;
    update public.claude_confirmations set used_at = now() where id = c.id;
    return jsonb_build_object('action', 'reply', 'comment_id', pc.id, 'reply_text', c.reply_text, 'brand_id', pc.brand_id);
  end if;

  if c.action = 'trash' then
    -- Todo o nada: si una cambió, no se toca ninguna.
    for v_item in select * from jsonb_array_elements(c.items) loop
      v_post := (v_item ->> 'post_id')::uuid;
      perform 1 from public.posts where id = v_post for update;
      if not found then
        raise exception 'post_not_found' using errcode = 'P0002';
      end if;
      perform 1 from public.post_targets where post_id = v_post for update;
      if public.post_fingerprint(v_post) is distinct from v_item ->> 'fingerprint' then
        raise exception 'confirmation_stale' using errcode = 'P0001';
      end if;
      v_ids := v_ids || v_post;
    end loop;
    update public.claude_confirmations set used_at = now() where id = c.id;
    foreach v_post in array v_ids loop
      perform public.trash_post_as(v_post, v_uid);
    end loop;
    return jsonb_build_object(
      'action', 'trash',
      'post_ids', to_jsonb(v_ids),
      'brand_id', (select brand_id from public.posts where id = v_ids[1])
    );
  end if;

  perform 1 from public.posts where id = c.post_id for update;
  perform 1 from public.post_targets where post_id = c.post_id for update;
  if public.post_fingerprint(c.post_id) is distinct from c.fingerprint then
    raise exception 'confirmation_stale' using errcode = 'P0001';
  end if;
  update public.claude_confirmations set used_at = now() where id = c.id;

  if c.action = 'remove' then
    foreach v_target in array c.target_ids loop
      v_one := public.request_target_removal_as(v_target, v_uid);
      -- Manual: la persona ya la borró en la app antes de decir que sí (así lo pide el resumen).
      if v_one ->> 'mode' = 'manual' then
        perform public.mark_target_removed_as(v_target, v_uid, 'manual');
      end if;
      v_results := v_results || jsonb_build_array(v_one);
    end loop;
    return (
      select jsonb_build_object('action', 'remove', 'post_id', p.id, 'brand_id', p.brand_id, 'results', v_results)
      from public.posts p where p.id = c.post_id
    );
  end if;

  if c.action in ('schedule', 'reschedule', 'publish_now') then
    v_at := case when c.action = 'publish_now' then now() + interval '2 minutes' else c.scheduled_at end;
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

  return (
    select jsonb_build_object('action', c.action, 'post_id', c.post_id, 'scheduled_at', p.scheduled_at, 'brand_id', p.brand_id, 'timezone', b.timezone)
    from public.posts p join public.brands b on b.id = p.brand_id
    where p.id = c.post_id
  );
end $$;
revoke all on function public.confirm_action(uuid) from public, anon;
grant execute on function public.confirm_action(uuid) to authenticated, service_role;
```

> Antes de pegar `confirm_action`, compararla línea por línea con la de `20261201000001_claude_reply_confirmations.sql`: lo de `reply`, programar, desprogramar y aprobar debe quedar igual.

- [ ] **Paso 4:** `supabase migration up && pnpm db:types`; `pnpm test:db -- claude-confirmations` y `pnpm test:web-int -- confirm` → pasan.
- [ ] **Paso 5: commit** `feat(db): confirmaciones de papelera y eliminación para Claude`

---

### Tarea 4: borrar en las redes (`@programador/publishers`)

**Archivos:** `packages/publishers/src/meta/graph.ts`, `packages/publishers/src/linkedin/api.ts`, `packages/publishers/src/remove.ts` (+ `remove.test.ts`), `packages/publishers/src/index.ts`

- [ ] **Paso 1: `graph.delete`** (en el objeto que devuelve `createGraphClient`, junto a `post`)

```ts
    /** DELETE: Graph responde { success: true }. */
    delete<T>(path: string, params: GraphParams, call?: CallOptions): Promise<T> {
      const url = endpoint(path)
      for (const [k, v] of entries(params)) url.searchParams.set(k, v)
      return send<T>(url, { method: 'DELETE' }, call)
    },
```

- [ ] **Paso 2: `deletePost` en LinkedIn** (dentro del objeto que devuelve `createLinkedInClient`)

```ts
    /** Borra un post propio. 204 si se borró. */
    async deletePost(urn: string): Promise<void> {
      await call('DELETE', `/rest/posts/${encodeURIComponent(urn)}`)
    },
```

- [ ] **Paso 3: pruebas que fallan** (`packages/publishers/src/remove.test.ts`)

```ts
import { describe, expect, it, vi } from 'vitest'
import { GraphError, type GraphClient } from './meta/graph'
import { LinkedInError } from './linkedin/api'
import { createLinkedInRemover, createMetaRemover } from './remove'

const ctx = { accessToken: 'tok', accountId: 'page', meta: {} }
const graphWith = (impl: () => Promise<unknown>) => ({ delete: vi.fn(impl) }) as unknown as GraphClient

describe('createMetaRemover', () => {
  it('borra con el token de la cuenta', async () => {
    const graph = graphWith(async () => ({ success: true }))
    expect(await createMetaRemover(graph, 'facebook').remove('123_456', ctx)).toEqual({ kind: 'removed' })
    expect(graph.delete).toHaveBeenCalledWith('123_456', { access_token: 'tok' })
  })

  it('si ya no existe, cuenta como eliminada', async () => {
    const graph = graphWith(async () => { throw new GraphError('Unsupported delete request', 400, 100, 33) })
    expect(await createMetaRemover(graph, 'instagram').remove('1', ctx)).toEqual({ kind: 'removed' })
  })

  it('temporal se reintenta; token malo no', async () => {
    const busy = graphWith(async () => { throw new GraphError('x', 500, 2) })
    expect(await createMetaRemover(busy, 'facebook').remove('1', ctx)).toMatchObject({ kind: 'error', transient: true })
    const token = graphWith(async () => { throw new GraphError('x', 400, 190) })
    expect(await createMetaRemover(token, 'facebook').remove('1', ctx)).toMatchObject({ kind: 'error', transient: false })
  })
})

describe('createLinkedInRemover', () => {
  it('borra, y un 404 cuenta como eliminada', async () => {
    const ok = createLinkedInRemover(() => ({ deletePost: async () => {} }))
    expect(await ok.remove('urn:li:share:1', ctx)).toEqual({ kind: 'removed' })
    const gone = createLinkedInRemover(() => ({ deletePost: async () => { throw new LinkedInError('no', 404) } }))
    expect(await gone.remove('urn:li:share:1', ctx)).toEqual({ kind: 'removed' })
  })

  it('401 pide reconectar; sin respuesta se reintenta', async () => {
    const denied = createLinkedInRemover(() => ({ deletePost: async () => { throw new LinkedInError('no', 401) } }))
    expect(await denied.remove('u', ctx)).toMatchObject({ kind: 'error', transient: false })
    const down = createLinkedInRemover(() => ({ deletePost: async () => { throw new LinkedInError('sin respuesta', null) } }))
    expect(await down.remove('u', ctx)).toMatchObject({ kind: 'error', transient: true })
  })
})
```

- [ ] **Paso 4:** `pnpm --filter @programador/publishers test -- remove` → falla.

- [ ] **Paso 5: implementación** (`packages/publishers/src/remove.ts`)

```ts
import { createLinkedInClient, LinkedInError } from './linkedin/api'
import { classifyMetaError } from './meta/errors'
import { GraphError, type GraphClient } from './meta/graph'
import type { PublishContext } from './types'

export type RemoveResult = { kind: 'removed' } | { kind: 'error'; transient: boolean; message: string }

/** Borra una publicación ya hecha. Nunca lanza excepciones. "Ya no existe" cuenta como eliminada. */
export interface Remover {
  remove(externalId: string, ctx: PublishContext): Promise<RemoveResult>
}

const NAME = { facebook: 'Facebook', instagram: 'Instagram' } as const

/** Graph responde 100/33 (o 404) cuando el objeto ya no existe. */
const isGone = (err: unknown) => err instanceof GraphError && (err.status === 404 || (err.code === 100 && err.subcode === 33))

export function createMetaRemover(graph: GraphClient, network: 'facebook' | 'instagram'): Remover {
  return {
    async remove(externalId, ctx) {
      try {
        await graph.delete(externalId, { access_token: ctx.accessToken })
        return { kind: 'removed' }
      } catch (err) {
        if (isGone(err)) return { kind: 'removed' }
        const c = classifyMetaError(err)
        return { kind: 'error', transient: c.category === 'transient', message: `No se pudo eliminar de ${NAME[network]}: ${c.message}` }
      }
    },
  }
}

type LinkedInDeleter = { deletePost(urn: string): Promise<void> }

export function createLinkedInRemover(client: (token: string) => LinkedInDeleter): Remover {
  return {
    async remove(externalId, ctx) {
      try {
        await client(ctx.accessToken).deletePost(externalId)
        return { kind: 'removed' }
      } catch (err) {
        if (err instanceof LinkedInError) {
          if (err.status === 404 || err.status === 410) return { kind: 'removed' }
          if (err.status === 401 || err.status === 403) {
            return { kind: 'error', transient: false, message: 'LinkedIn rechazó el acceso; hay que reconectar el perfil.' }
          }
          if (err.status !== null && err.status < 500 && err.status !== 429) {
            return { kind: 'error', transient: false, message: `No se pudo eliminar de LinkedIn: ${err.message}` }
          }
        }
        return { kind: 'error', transient: true, message: `No se pudo eliminar de LinkedIn: ${(err as Error).message}` }
      }
    },
  }
}

/** Atajo para el worker. */
export const linkedInDeleter = (version: string) => (token: string) => createLinkedInClient(token, { version })
```

- [ ] **Paso 6:** agregar `export * from './remove'` a `packages/publishers/src/index.ts`. Si `classifyMetaError` devuelve un tipo sin `category` exportado, importar su tipo (`ClassifiedError`) en lugar de adivinar.
- [ ] **Paso 7:** `pnpm --filter @programador/publishers test` → pasa. `pnpm -r typecheck` (o el comando de tipos del repo) sin errores.
- [ ] **Paso 8: commit** `feat(publishers): borrar publicaciones en Facebook, Instagram y LinkedIn`

---

### Tarea 5: tareas del worker

**Archivos:** `apps/worker/src/jobs/remove-targets.ts` (+ `remove-targets.test.ts`), `apps/worker/src/jobs/purge-trash.ts`, `apps/worker/src/index.ts`

- [ ] **Paso 1: pruebas que fallan** (`remove-targets.test.ts`, con un `db` falso como en `fake-tables.test-helper.ts` o con `vi.fn` para `rpc`):
  1. Un destino tomado con remover que responde `removed` → llama `finish_removal` con `p_outcome: 'removed'`.
  2. Error temporal con `removal_attempts` 1 → `retry` con `p_retry_sec: 600` y el mensaje.
  3. Error temporal con `removal_attempts` 3 → `failed`.
  4. Error no temporal → `failed` con el mensaje de la red.
  5. Red sin remover (TikTok) o sin `external_id` → `failed` con "No se puede eliminar desde aquí; bórrala en la app y márcala como eliminada."
  6. Cuenta por reconectar → `failed` con "La cuenta necesita reconectarse."
  7. Si leer la cuenta lanza (falla de base) → no llama `finish_removal`: el candado de 5 minutos vence y se reintenta.

- [ ] **Paso 2: implementación** (`apps/worker/src/jobs/remove-targets.ts`)

```ts
import { readSecret, type Db } from '@programador/db'
import type { Network, PublishContext, Remover } from '@programador/publishers'

export const MAX_REMOVAL_ATTEMPTS = 3
const RETRY_SEC = 600
const MANUAL = 'No se puede eliminar desde aquí; bórrala en la app y márcala como eliminada.'

export interface RemoveDeps {
  db: Db
  removers: Partial<Record<Network, Remover>>
  /** Por defecto lee la cuenta y su token de la base. */
  loadAccount?: (id: string) => Promise<{ network: Network; status: string; ctx: PublishContext }>
}

async function loadAccountFrom(db: Db, id: string) {
  const { data, error } = await db.from('social_accounts').select('network, external_id, status, meta, access_token_secret_id').eq('id', id).single()
  if (error) throw error
  const token = data.access_token_secret_id ? await readSecret(db, data.access_token_secret_id) : null
  return {
    network: data.network as Network,
    status: token ? data.status : 'needs_reconnect',
    ctx: { accessToken: token ?? '', accountId: data.external_id, meta: (data.meta ?? {}) as Record<string, unknown> },
  }
}

export async function removeTargets(deps: RemoveDeps, limit = 5): Promise<void> {
  const { data: claimed, error } = await deps.db.rpc('claim_removals', { p_limit: limit })
  if (error) throw error
  const load = deps.loadAccount ?? ((id: string) => loadAccountFrom(deps.db, id))

  for (const row of claimed ?? []) {
    const finish = async (outcome: 'removed' | 'retry' | 'failed', message?: string) => {
      const { error: finishError } = await deps.db.rpc('finish_removal', {
        p_target_id: row.id, p_outcome: outcome, p_error: message, p_retry_sec: RETRY_SEC,
      })
      if (finishError) throw finishError
      console.log(`[remove] ${row.id} ${outcome}${message ? `: ${message}` : ''}`)
    }
    try {
      const account = await load(row.social_account_id)
      const remover = deps.removers[account.network]
      if (!remover || !row.external_id) { await finish('failed', MANUAL); continue }
      if (account.status !== 'active') { await finish('failed', 'La cuenta necesita reconectarse.'); continue }
      const result = await remover.remove(row.external_id, account.ctx)
      if (result.kind === 'removed') await finish('removed')
      else if (result.transient && row.removal_attempts < MAX_REMOVAL_ATTEMPTS) await finish('retry', result.message)
      else await finish('failed', result.message)
    } catch (err) {
      // Falla de base o de lectura: el candado vence en 5 minutos y otro ciclo lo retoma.
      console.error(`[remove] ${row.id} error inesperado: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
}
```

- [ ] **Paso 3: `purge-trash.ts`**

```ts
import type { Db } from '@programador/db'

/** Borra lo que lleva más de `days` días en la papelera. Las estadísticas no se tocan. */
export async function purgeTrash(db: Db, days = 30): Promise<void> {
  const { data, error } = await db.rpc('purge_trash', { p_days: days })
  if (error) throw error
  if (data) console.log(`[purge-trash] ${data} publicaciones borradas de la papelera`)
}
```

- [ ] **Paso 4: conectar en `apps/worker/src/index.ts`**

```ts
import { createLinkedInRemover, createMetaRemover, linkedInDeleter } from '@programador/publishers'
import { removeTargets } from './jobs/remove-targets'
import { purgeTrash } from './jobs/purge-trash'
import { isInstagramLogin } from './publish/route-instagram'

const instagramRemovers = { viaFacebook: createMetaRemover(graph, 'instagram'), direct: createMetaRemover(instagramGraph, 'instagram') }
const removers = {
  facebook: createMetaRemover(graph, 'facebook'),
  // Mismo camino que al publicar: login de Instagram habla con graph.instagram.com.
  instagram: { remove: (id: string, ctx: PublishContext) => (isInstagramLogin(ctx.meta) ? instagramRemovers.direct : instagramRemovers.viaFacebook).remove(id, ctx) },
  linkedin: createLinkedInRemover(linkedInDeleter(env.LINKEDIN_API_VERSION)),
}
```

y en la lista de tareas, después de `publish`:

```ts
    // Solo hay trabajo si alguien pidió eliminar algo; cada vuelta, para que se vea rápido en el panel.
    { name: 'remove-targets', run: watched('Eliminar de las redes', () => removeTargets({ db, removers })) },
    { name: 'purge-trash', run: every(24 * 60 * 60_000, () => purgeTrash(db, 30)) },
```

(importar `PublishContext` como tipo desde `@programador/publishers`). Instagram tiene remover desde ya, pero la base lo manda a modo manual hasta la tarea 13: `removal_mode('instagram')` es `'manual'`, así que nunca queda `removing`.

- [ ] **Paso 5:** `pnpm --filter worker test` → pasa; tipos sin errores.
- [ ] **Paso 6: commit** `feat(worker): eliminar de las redes y vaciar la papelera`

---

### Tarea 6: estados, errores y operaciones compartidas en la web

**Archivos:** `apps/web/src/lib/posts/status.ts`, `board.ts` (+ test), `errors.ts` (+ test), `trash.ts` (+ test)

- [ ] **Paso 1: `status.ts`**

```ts
export type TargetStatus = 'draft' | 'pending_approval' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'expired' | 'paused' | 'needs_review' | 'removing' | 'removed'
```

y en los mapas: `removing: 'Eliminando'` / `'active'`, `removed: 'Eliminada'` / `'neutral'`. `EDITABLE` no cambia (lo eliminado no se edita).

- [ ] **Paso 2: `board.ts`.** `removing` va a `'published'` (sigue en la red mientras tanto). `removed` no va en el tablero: cambiar el tipo a `const BY_STATUS: Record<Exclude<TargetStatus, 'removed'>, BoardColumnId>`, `columnOf(status)` devuelve `BoardColumnId | null` (`null` para `removed`) y `statusesOf` recorre solo las llaves de `BY_STATUS`. Agregar `'removing'` a `BOARD_STATUS_ORDER` antes de `'published'`. Ajustar quien llame `columnOf` para saltar `null`. Prueba: `statusesOf('published')` es `['published', 'removing']` y ninguna columna incluye `removed`.

- [ ] **Paso 3: `errors.ts`**, agregar a `MESSAGES`:

```ts
  post_in_trash: 'La publicación está en la papelera; restáurala para cambiarla.',
  post_in_progress: 'Se está publicando o eliminando en este momento; espera un minuto.',
  post_has_published: 'Ya salió en alguna red: elimínala primero de las redes donde salió.',
  post_scheduled: 'Está programada o por aprobar: confírmalo antes de mandarla a la papelera.',
  post_not_in_trash: 'La publicación no está en la papelera.',
  post_all_removed: 'Ya se eliminó de todas sus redes; no hay qué restaurar.',
  target_not_published: 'Solo se puede eliminar lo que ya está publicado.',
  target_not_found: 'Esa red ya no está en la publicación.',
  invalid_items: 'Elige de 1 a 20 publicaciones.',
```

Ojo: `dbErrorMessage` busca por `includes`, en el orden del objeto. `post_in_trash` no choca con otras llaves; `target_not_published` debe ir antes de cualquier llave que sea parte de ella (no hay). Agregar un caso de prueba por mensaje nuevo en `errors.test.ts`.

- [ ] **Paso 4: pruebas de `trash.ts`** (`trash.test.ts`, con un `db` falso cuyo `rpc` se espía). Casos: `trashPosts` junta resultados por publicación (una bien, una con `post_has_published`) y devuelve `{ trashed: [...], failed: [{ postId, error }] }`; `requestRemoval` devuelve `mode` y `permalink`; un error sin `code` (red caída) da `LOST_RESPONSE`.

- [ ] **Paso 5: `apps/web/src/lib/posts/trash.ts`**

```ts
import type { Db } from '@programador/db'
import { dbErrorMessage } from './errors'
import { LOST_RESPONSE } from './status'

export type Simple = { ok: true } | { ok: false; error: string }
const result = (error: { message: string; code?: string } | null): Simple =>
  !error ? { ok: true } : { ok: false, error: error.code ? dbErrorMessage(error) : LOST_RESPONSE }

/** Una por una: si una falla, las demás sí se van. Devuelve cuáles no y por qué. */
export async function trashPosts(db: Db, postIds: string[], draftsOnly = false) {
  const trashed: string[] = []
  const failed: { postId: string; error: string }[] = []
  for (const postId of postIds) {
    const { error } = await db.rpc('trash_post', { p_post_id: postId, p_drafts_only: draftsOnly })
    const r = result(error)
    if (r.ok) trashed.push(postId)
    else failed.push({ postId, error: r.error })
  }
  return { trashed, failed }
}

export const restorePost = async (db: Db, postId: string) => result((await db.rpc('restore_post', { p_post_id: postId })).error)
export const purgePost = async (db: Db, postId: string) => result((await db.rpc('purge_post', { p_post_id: postId })).error)
export const markRemovedManual = async (db: Db, targetId: string) =>
  result((await db.rpc('mark_target_removed_manual', { p_target_id: targetId })).error)

export type RemovalResult = { ok: true; mode: 'api' | 'manual'; network: string; permalink: string | null } | { ok: false; error: string }

export async function requestRemoval(db: Db, targetId: string): Promise<RemovalResult> {
  const { data, error } = await db.rpc('request_target_removal', { p_target_id: targetId })
  if (error || !data) return result(error ?? { message: 'sin respuesta' }) as { ok: false; error: string }
  const r = data as { mode: 'api' | 'manual'; network: string; permalink: string | null }
  return { ok: true, mode: r.mode, network: r.network, permalink: r.permalink }
}

export interface TrashItem {
  postId: string
  brandId: string
  caption: string
  title: string | null
  deletedAt: string
  networks: { network: string; status: string }[]
}

/** Lo que está en la papelera, lo más reciente primero. */
export async function readTrash(db: Db, opts: { brandId?: string; limit?: number } = {}): Promise<TrashItem[]> {
  let query = db.from('posts')
    .select('id, brand_id, base_caption, title, deleted_at, post_targets(status, social_accounts(network))')
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
    .limit(opts.limit ?? 100)
  if (opts.brandId) query = query.eq('brand_id', opts.brandId)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return (data ?? []).map((p) => ({
    postId: p.id,
    brandId: p.brand_id,
    caption: p.base_caption,
    title: p.title,
    deletedAt: p.deleted_at!,
    networks: p.post_targets.map((t) => ({ network: t.social_accounts?.network ?? '?', status: t.status })),
  }))
}
```

- [ ] **Paso 6:** pruebas unitarias de la web (`pnpm --filter web test`) → pasan; tipos sin errores (los `Record<TargetStatus, …>` que falten saldrán como error de tipos: completar cada uno).
- [ ] **Paso 7: commit** `feat(web): estados y operaciones de papelera`

---

### Tarea 7: lo que está en la papelera no aparece en el panel

**Archivos:** `apps/web/src/lib/posts/queries.ts`, `days.ts`, `apps/web/src/lib/planning/queries.ts`, `apps/web/src/app/(app)/hoy/page.tsx`, `apps/worker/src/jobs/weekly-report.ts`, `apps/web/src/app/(app)/calendar/notion-actions.ts`

- [ ] **Paso 1:** agregar `.is('deleted_at', null)` en:
  - `loadCalendar` (consulta de `posts`), `loadPostDays`, `loadCollaboratorSuggestions` (`queries.ts:210`), `planning/queries.ts:131`, las tres consultas de `weekly-report.ts` (46, 52, 54).
- [ ] **Paso 2: tablero (`loadBoard`).** `BOARD_SELECT` ya usa `posts!inner(...)`: agregar `deleted_at` al select de `posts` y `.is('posts.deleted_at', null)` a `rowsQuery`. En `countQuery` cambiar el select a `'id, posts!inner(deleted_at)'` y agregar el mismo filtro. Igual en `countPending` y en las cuentas de `hoy/page.tsx` (líneas 68–81): toda consulta a `post_targets` que cuente o liste pasa por `posts!inner(deleted_at)` con `.is('posts.deleted_at', null)`.
- [ ] **Paso 3: Notion.** En `notion-actions.ts` (38 y 75) revisar qué hace con una pieza cuyo post está en la papelera: si busca "¿ya existe un post para esta página?", lo de la papelera cuenta como existente (no se vuelve a importar en silencio). No cambiar la lógica; solo dejar un comentario si se confirma.
- [ ] **Paso 4: prueba a mano en local.** Con el panel en `localhost`: mandar un borrador a la papelera (después de la tarea 8) y revisar que desaparece de Calendario, Hoy, Pendientes y del calendario chico.
- [ ] **Paso 5: commit** `fix(web): lo que está en la papelera no aparece en calendario ni pendientes`

---

### Tarea 8: botones en la publicación

**Archivos:** `apps/web/src/app/(app)/posts/actions.ts`, `posts/[postId]/post-actions.tsx`, `posts/[postId]/page.tsx`, `apps/web/src/lib/posts/queries.ts` (`loadPost` trae `deleted_at`)

- [ ] **Paso 1: acciones** (reemplazan `deletePost`, en `posts/actions.ts`)

```ts
import { markRemovedManual, purgePost, requestRemoval, restorePost, trashPosts } from '@/lib/posts/trash'

export async function trashPost(postId: string): Promise<ActionResult> {
  const supabase = await createClient()
  const { failed } = await trashPosts(supabase, [postId])
  refresh(postId)
  return failed.length ? { ok: false, error: failed[0].error, postId } : { ok: true, postId }
}

export async function trashMany(postIds: string[]) {
  const supabase = await createClient()
  const outcome = await trashPosts(supabase, postIds.slice(0, 100))
  refresh()
  return outcome
}

export async function restoreFromTrash(postId: string): Promise<ActionResult> {
  const r = await restorePost(await createClient(), postId)
  refresh(postId); revalidatePath('/papelera')
  return r.ok ? { ok: true, postId } : { ok: false, error: r.error, postId }
}

export async function purgeFromTrash(postId: string): Promise<ActionResult> {
  const r = await purgePost(await createClient(), postId)
  revalidatePath('/papelera')
  return r.ok ? { ok: true, postId } : { ok: false, error: r.error, postId }
}

export async function removeFromNetwork(postId: string, targetId: string) {
  const r = await requestRemoval(await createClient(), targetId)
  refresh(postId)
  return r
}

export async function markRemoved(postId: string, targetId: string): Promise<ActionResult> {
  const r = await markRemovedManual(await createClient(), targetId)
  refresh(postId)
  return r.ok ? { ok: true, postId } : { ok: false, error: r.error, postId }
}
```

Borrar `deletePost` y su import. Buscar otros usos con `grep -rn deletePost apps/web/src` (hoy solo `post-actions.tsx`).

- [ ] **Paso 2: `PostActions`.** El botón "Borrar" pasa a "Mandar a la papelera" con `trashPost`, visible cuando ningún destino está `published`, `publishing`, `removing` o `needs_review`. El `confirm()` dice: "¿Mandar a la papelera? Se puede restaurar durante 30 días." Si la publicación ya está en la papelera, en su lugar se ve un aviso ("En la papelera desde …") y el botón "Restaurar".

- [ ] **Paso 3: `TargetActions`** recibe `network`, `permalink` y `status`:
  - `published` y la red es Facebook o LinkedIn: botón "Eliminar de {red}" → `confirm('¿Eliminar de {red}? Se borra de la red y no se puede deshacer.')` → `removeFromNetwork`. Si regresa `mode: 'manual'` (sin id), mostrar el aviso manual de abajo.
  - `published` en Instagram o TikTok (o sin id): texto "Bórrala en la app de {red}" con el enlace (`permalink`) y botón "Ya la borré" → `confirm('¿Ya no aparece en {red}? Quedará como eliminada.')` → `markRemoved`. En Facebook y LinkedIn también se ofrece "Ya la borré" como enlace secundario (para quien la borró a mano).
  - `removing`: texto "Eliminando de {red}…" (el worker la toma en el siguiente minuto).
  - `removed`: nada (el badge ya dice "Eliminada").
  - Si `last_error` existe en un destino `published` después de un intento de borrar, ya se muestra con el bloque de error que hay hoy.

  Para saber si la red tiene API sin duplicar la regla de la base, `page.tsx` pasa `removable={['facebook','linkedin'].includes(network) && Boolean(t.external_id)}`; dejar un comentario que apunte a `removal_mode` en la migración `20261202000002`.

- [ ] **Paso 4: `page.tsx`.** Cambiar `canDelete` por `canTrash` con la regla del paso 2 y pasar `deletedAt`. Con la publicación en la papelera, ocultar Editar, Aprobar y Desprogramar.

- [ ] **Paso 5: prueba a mano en local** con una publicación de prueba creada con `admin` en estado `published` en Facebook (sin red real: el worker local intentará borrar y fallará con token inválido; revisar que regresa a "Publicada" con el error) y otra en TikTok ("Ya la borré" → "Eliminada" y, como era la única red, la publicación aparece en `/papelera`).
- [ ] **Paso 6: commit** `feat(web): papelera y eliminar de una red desde la publicación`

---

### Tarea 9: vista Papelera

**Archivos:** `apps/web/src/app/(app)/papelera/page.tsx`, `papelera/trash-list.tsx`, `apps/web/src/app/(app)/sidebar.tsx`

- [ ] **Paso 1: página** (servidor): `readTrash(await createClient(), { limit: 200 })`, `loadBrands()` para el nombre y color de la marca. Encabezado "Papelera" con el texto "Se borra sola a los 30 días. Los números de lo que se publicó se quedan en Estadísticas." Si está vacía: "La papelera está vacía."
- [ ] **Paso 2: `trash-list.tsx`** (cliente): una tarjeta por publicación con punto de marca, texto (o título) recortado a 2 líneas, "Hace N días · se borra el {fecha}" (`deletedAt + 30 días`, en `TEAM_TZ`), las redes con su badge (`StatusBadge`), y dos botones: "Restaurar" (`restoreFromTrash`) y "Eliminar ya" (`confirm('Se borra para siempre del Planner. Lo que se publicó no cambia en las redes. ¿Seguir?')` → `purgeFromTrash`). Si todas las redes están `removed`, "Restaurar" no se muestra. Usar `useTransition` y `router.refresh()` como `post-actions.tsx`.
- [ ] **Paso 3: enlace** en `sidebar.tsx`: `{ href: '/papelera', label: 'Papelera', icon: Trash2 }` al final del grupo de contenido (no en la barra móvil; en el celular se llega desde el menú "Más" si existe, si no desde la barra lateral).
- [ ] **Paso 4: prueba a mano en local.** Restaurar, eliminar ya, y que la tarjeta desaparece.
- [ ] **Paso 5: commit** `feat(web): vista Papelera`

---

### Tarea 10: selección múltiple en Pendientes y Calendario

**Archivos:** `apps/web/src/components/selection-bar.tsx`, el tablero de `pendientes` (componente que pinta `BoardItem`), `apps/web/src/app/(app)/calendar/calendar-grid.tsx`

- [ ] **Paso 1: barra** (`selection-bar.tsx`, cliente)

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2, X } from 'lucide-react'
import { Button, Notice } from '@/components/ui'
import { trashMany } from '@/app/(app)/posts/actions'

/** Abajo de la pantalla mientras hay algo elegido. Lo publicado no se puede mandar a la papelera: se lista aparte. */
export function SelectionBar({ postIds, onClear }: { postIds: string[]; onClear: () => void }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [failed, setFailed] = useState<{ postId: string; error: string }[]>([])
  if (!postIds.length && !failed.length) return null
  const run = () => start(async () => {
    if (!confirm(`¿Mandar ${postIds.length} a la papelera? Lo programado deja de estar programado.`)) return
    const r = await trashMany(postIds)
    setFailed(r.failed)
    onClear()
    router.refresh()
  })
  return (
    <div className="fixed inset-x-4 bottom-20 z-30 mx-auto max-w-xl space-y-2 rounded-lg border bg-surface p-3 shadow-lg md:bottom-6">
      {postIds.length > 0 && (
        <div className="flex items-center gap-2">
          <span className="text-body text-fg">{postIds.length} elegidas</span>
          <Button variant="danger" size="sm" disabled={pending} onClick={run}><Trash2 aria-hidden />Mandar a la papelera</Button>
          <Button size="sm" variant="ghost" onClick={onClear}><X aria-hidden />Cancelar</Button>
        </div>
      )}
      {failed.length > 0 && (
        <Notice>
          {failed.length} no se movieron:
          <ul className="mt-1 list-disc pl-5">
            {failed.map((f) => <li key={f.postId}><a className="underline" href={`/posts/${f.postId}`}>Abrir</a>: {f.error}</li>)}
          </ul>
        </Notice>
      )}
    </div>
  )
}
```

(Revisar en `@/components/ui` los nombres reales de variantes; si no hay `ghost`, usar la que exista para botones secundarios.)

- [ ] **Paso 2: Pendientes.** Botón "Seleccionar" en el encabezado que activa un modo con casilla en cada tarjeta. Se eligen publicaciones (`postId`), no destinos: elegir una tarjeta elige su publicación. Lo publicado ("Publicada") no lleva casilla: para eso está "Eliminar de {red}" en la publicación. Abajo, `SelectionBar`.
- [ ] **Paso 3: Calendario.** Mismo botón "Seleccionar" en la barra del calendario; en modo selección, tocar una tarjeta la marca en vez de abrirla. Tarjetas con algún destino `published` no se pueden marcar (se ven atenuadas).
- [ ] **Paso 4: prueba a mano en local** en escritorio y en ancho de celular (375 px): elegir tres (una con un destino publicado creado con `admin`), mandar, y ver que dos se van y la tercera aparece en la lista de "no se movieron" con el mensaje "Ya salió en alguna red…".
- [ ] **Paso 5: commit** `feat(web): elegir varias publicaciones y mandarlas a la papelera`

---

### Tarea 11: "eliminada" en Estadísticas

**Archivos:** `apps/web/src/lib/stats/queries.ts`, `apps/web/src/app/(app)/estadisticas/*`, `apps/web/src/lib/mcp/read.ts` (si `get_post` muestra números)

- [ ] **Paso 1:** donde se lee `post_stats`, agregar `removed_at` al select y `removedAt: string | null` al tipo de fila.
- [ ] **Paso 2:** en la tarjeta o fila de cada publicación (`top-post-card.tsx`, `post-thumb.tsx` o donde se pinte el texto de la publicación), si `removedAt`, mostrar `<Tag>Eliminada</Tag>` junto al nombre. Los totales no cambian.
- [ ] **Paso 3:** prueba unitaria si el archivo de consultas tiene pruebas de mapeo; si no, revisar a mano con una fila de `post_stats` con `removed_at`.
- [ ] **Paso 4: commit** `feat(web): Estadísticas marca lo eliminado`

---

### Tarea 12: herramientas de Claude

**Archivos:** `apps/web/src/lib/mcp/read.ts`, `apps/web/src/lib/mcp/trash.ts` (+ test), `apps/web/src/lib/mcp/server.ts`, `apps/web/src/lib/claude-activity-line.ts` (+ test), `apps/web/src/lib/mcp/handler.int.test.ts`

- [ ] **Paso 1: lecturas.** En `read.ts`: `readAgenda` y la consulta de `list_pending` (línea ~382 y las de destinos) excluyen la papelera igual que el panel. `POST_SELECT` agrega `deleted_at`; `get_post` muestra "En la papelera desde {fecha}" cuando aplica, y los destinos `removing`/`removed` con su etiqueta. `readDraftState` devuelve `deletedAt` y `states` incluye `external_id` y `permalink` de cada destino (para `prepare_remove_from_network`).

- [ ] **Paso 2: pruebas puras que fallan** (`apps/web/src/lib/mcp/trash.test.ts`):
  - `formatTrashConfirmation` con dos publicaciones: lista marca, fecha local y texto recortado de cada una, dice "lo programado deja de estar programado", "se puede restaurar 30 días" y termina con "Muestra este resumen… confirmation_id X".
  - `formatRemoveConfirmation` con Facebook (API) y TikTok (manual): Facebook dice "se borra de la red y no se puede deshacer"; TikTok dice "bórrala tú en la app ({permalink}) y confirma solo cuando ya no esté".
  - `pickRemovalTargets(states, networks?)`: sin redes elige todos los `published`; con `['instagram']` solo ese; si una red pedida no está publicada, devuelve el problema "No está publicada en Instagram."
  - `formatTrash(items)`: vacío → "La papelera está vacía."; con datos, una línea por publicación con id, marca, redes y "se borra el …". Textos de terceros con `oneLine`/`cut` como en `comments.ts`.
  - `trashDraftProblem(states)`: si algo está programado o por aprobar → "Está programada: usa prepare_trash."; publicado → mensaje de `post_has_published`.

- [ ] **Paso 3:** implementar `apps/web/src/lib/mcp/trash.ts` con esas cinco funciones puras (sin acceso a la base). Reusar `cut`/`oneLine`: moverlos de `comments.ts` a un `lib/mcp/text.ts` compartido si hace falta, sin cambiar su comportamiento.

- [ ] **Paso 4: herramientas** en `server.ts` (mismo patrón que las de 0c: `act(...)`, `WRITE` en las que cambian algo, `PREPARE_NOTE` en las `prepare_*`):

| Herramienta | Entrada | Qué hace |
| --- | --- | --- |
| `list_trash` | `brand_id?` | `readTrash` + `formatTrash`. Solo lectura (no se registra). |
| `trash_draft` | `post_id` | `trash_post` con `p_drafts_only: true`. Si responde `post_scheduled`, el texto dice "Está programada: usa prepare_trash." |
| `restore_from_trash` | `post_id` | `restore_post`. "Restaurada como borrador; prográmala de nuevo si hace falta." |
| `prepare_trash` | `post_ids` (1–20, sin repetidos) | Lee la huella de cada una con `read_post_fingerprint` antes de revisar; rechaza si alguna está publicada o en curso (sin guardar nada); guarda con `prepare_trash_confirmation`; resumen con `formatTrashConfirmation`. |
| `prepare_remove_from_network` | `post_id`, `networks?` (`instagram`, `facebook`, `tiktok`, `linkedin`) | Huella, `pickRemovalTargets`, `prepare_remove_confirmation`, resumen con `formatRemoveConfirmation`. El modo de cada red se calcula igual que la base: Facebook y LinkedIn con id → API; lo demás manual. |

  Descripciones (en español, dicen cuándo usarla): `trash_draft` "Manda un borrador a la papelera (se puede restaurar 30 días). Si está programado usa prepare_trash."; `prepare_remove_from_network` "Elimina de una o varias redes algo ya publicado. En Facebook y LinkedIn lo borra el Planner; en Instagram y TikTok la persona lo borra en la app y luego confirma."

- [ ] **Paso 5: ramas en `confirm`.** Después de `confirmAction`, antes de la rama de publicaciones:

```ts
      if (raw.action === 'trash') {
        const r = data as { post_ids: string[]; brand_id: string | null }
        return {
          brandId: r.brand_id, entity: r.post_ids.join(','),
          text: `${r.post_ids.length === 1 ? 'Quedó' : `Quedaron ${r.post_ids.length}`} en la papelera; se puede restaurar 30 días con restore_from_trash.`,
        }
      }
      if (raw.action === 'remove') {
        const r = data as { post_id: string; brand_id: string | null; results: { network: string; mode: 'api' | 'manual' }[] }
        const api = r.results.filter((x) => x.mode === 'api').map((x) => NETWORK_NAME[x.network] ?? x.network)
        const manual = r.results.filter((x) => x.mode === 'manual').map((x) => NETWORK_NAME[x.network] ?? x.network)
        const parts = [
          api.length ? `Se está eliminando de ${api.join(' y ')}; en un minuto revisa con get_post.` : '',
          manual.length ? `Quedó como eliminada en ${manual.join(' y ')}.` : '',
        ].filter(Boolean)
        return { brandId: r.brand_id, entity: r.post_id, text: parts.join(' ') }
      }
```

(`NETWORK_NAME`: exportarlo de `comments.ts` o del nuevo `text.ts`.) Sumar las acciones `trash` y `remove` a la lectura previa de `claude_confirmations` en `confirm` para el `trace`: con `items`, la entidad es el primer `post_id`.

- [ ] **Paso 6: instrucciones del servidor (`INSTRUCTIONS`).** Agregar: "Para borrar: lo que no ha salido va a la papelera (trash_draft o prepare_trash); lo que ya salió se elimina de cada red con prepare_remove_from_network. En Instagram y TikTok la persona lo borra en la app antes de decir que sí. La papelera se vacía sola a los 30 días."

- [ ] **Paso 7: actividad.** En `claude-activity-line.ts`: `trash_draft` "Mandó un borrador a la papelera", `restore_from_trash` "Restauró de la papelera", `prepare_trash` "Preparó mandar a la papelera", `prepare_remove_from_network` "Preparó eliminar de redes"; y en `confirm`, los textos para `trash` y `remove`. Con prueba.

- [ ] **Paso 8: prueba de punta a punta** (`handler.int.test.ts`): la lista de herramientas pasa de 20 a 25. Nuevo bloque "papelera desde Claude": `create_draft` → `trash_draft` → `list_trash` la muestra → `restore_from_trash` → `prepare_trash` de esa y otra → `confirm` → ambas en la papelera. Y "eliminar desde Claude": con `admin`, una publicación con destino TikTok `published` → `prepare_remove_from_network` → `confirm` → `get_post` la muestra "Eliminada" y la publicación está en la papelera.

- [ ] **Paso 9:** `pnpm --filter web test` y `pnpm test:web-int` → pasan.
- [ ] **Paso 10: commit** `feat(web): papelera y eliminar de redes desde Claude`

---

### Tarea 13: Instagram por API (en producción, con la persona)

Solo después de desplegar las tareas 1–12. Hoy Instagram es manual.

- [ ] **Paso 1: script** `apps/worker/src/cli/eliminar-prueba.ts`: recibe `--target <post_target_id>`, lee el destino y su cuenta con service role, y llama `createMetaRemover(...)` (por el camino correcto según `meta.login`) con el `external_id`. Imprime solo el resultado (`removed` o el mensaje), nunca el token. No cambia la base.
- [ ] **Paso 2: la persona** publica en Instagram, desde el Planner, una publicación de prueba en la cuenta que elija y pasa el id del destino. Correr en el servidor (lo corre la persona o se pide permiso para el `ssh`):

```bash
ssh deploy@77.42.14.27 'docker exec programador-worker-1 node_modules/.bin/tsx src/cli/eliminar-prueba.ts --target <id>'
```

- [ ] **Paso 3:** si responde `removed` y ya no aparece en Instagram, probar también una cuenta con login de Instagram (Freeby). Si las dos funcionan: migración `20261203000001_instagram_removal_api.sql` con `removal_mode` devolviendo `'api'` para `instagram`, y en el panel `removable` incluye Instagram. Si Meta pide un permiso nuevo, anotar cuál en el diseño, agregarlo en la app de Meta y reconectar las cuentas; mientras, sigue manual.
- [ ] **Paso 4: commit** `feat: Instagram se elimina desde el Planner` (solo si se activó).

---

### Tarea 14: cierre

- [ ] **Paso 1:** `pnpm test:db` (solo las 7 previas), `pnpm --filter web test`, `pnpm --filter worker test`, `pnpm --filter @programador/publishers test`, `pnpm test:web-int`.
- [ ] **Paso 2:** revisión de código de toda la rama (subagente revisor) y arreglar lo que salga.
- [ ] **Paso 3:** unir `mcp-0d` a `main`, `git push`.
- [ ] **Paso 4: la persona** corre `supabase db push --remote` (tres migraciones) y dice "Despliega".
- [ ] **Paso 5:** después del despliegue: `/papelera` responde, `/api/mcp` sigue en 401 sin token. Prueba real con la persona: mandar a la papelera un borrador de prueba, restaurarlo, eliminar de Facebook una publicación de prueba y ver que en Estadísticas sale "Eliminada".
- [ ] **Paso 6:** "Resultado de 0d" en `docs/specs/2026-11-18-mcp-planner.md`, y actualizar `Planner.md` y `Planner-Tecnico.md` en la bóveda (papelera, eliminar de redes, herramientas nuevas de Claude).
