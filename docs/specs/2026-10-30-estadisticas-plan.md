# Estadísticas de redes: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Traer métricas de Instagram, Facebook y TikTok con el worker y mostrarlas en `/estadisticas` y en el detalle de cada publicación.

**Architecture:** Lectores puros en `packages/publishers` (Graph y Zernio, probados con MSW), job `sync-stats` en el worker, tablas de solo lectura para el equipo, página en `apps/web`. La pestaña Anuncios se llena al ejecutar el Plan B.

**Spec:** `docs/specs/2026-10-30-estadisticas-design.md`.

## Reglas

- **NUNCA** `supabase db reset` ni `next build`/`pnpm build`. Migraciones: `supabase migration up` y `pnpm db:types`. `pnpm test:db` es seguro; marcas de prueba `Prueba …`.
- Sin llamadas reales a Meta o Zernio en pruebas automáticas. Sin secretos. Nada de publicar.
- Español en la interfaz y comentarios, escasos. `cn` solo concatena. Commit por tarea con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Verificar con `pnpm --filter web test|typecheck|lint`, `pnpm --filter @programador/publishers test`, `pnpm --filter @programador/worker test`.

---

### Task 1: Base de datos

**Files:** Create `supabase/migrations/20261101000001_stats.sql`, `packages/db/tests/stats.test.ts`; regenerar `packages/db/src/types.ts`.

```sql
alter table public.social_accounts
  add column stats_synced_at timestamptz,
  add column stats_error text;

-- Último valor conocido de cada publicación de la cuenta, salga o no de Planner. null = la red no lo dio.
create table public.post_stats (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references public.social_accounts (id) on delete cascade,
  brand_id uuid not null references public.brands (id) on delete cascade,
  external_post_id text not null,
  published_at timestamptz not null,
  caption text not null default '',
  permalink text,
  thumbnail_url text,
  media_type text,
  views bigint, reach bigint, likes bigint, comments bigint, shares bigint, saves bigint, clicks bigint,
  avg_watch_ms bigint,
  completion_rate numeric(5, 4),
  -- Curva de retención: [{ "sec": 0, "share": 1 }, ...]; null si la red no la da.
  retention jsonb,
  synced_at timestamptz not null default now(),
  unique (social_account_id, external_post_id)
);
create index post_stats_brand_published on public.post_stats (brand_id, published_at desc);

-- Una fila por día: la curva de seguidores se arma con estas fotos.
create table public.account_stats_daily (
  social_account_id uuid not null references public.social_accounts (id) on delete cascade,
  brand_id uuid not null references public.brands (id) on delete cascade,
  day date not null,
  followers bigint, views bigint, reach bigint, interactions bigint,
  primary key (social_account_id, day)
);

alter table public.post_stats enable row level security;
alter table public.account_stats_daily enable row level security;
create policy post_stats_team_read on public.post_stats for select to authenticated using (public.is_team_member());
create policy account_stats_team_read on public.account_stats_daily for select to authenticated using (public.is_team_member());
revoke insert, update, delete on public.post_stats, public.account_stats_daily from authenticated;
```

Pruebas: el equipo lee y no escribe; quien no es del equipo no lee; al borrar la cuenta se borran sus filas; `social_accounts` sigue sin exponer columnas nuevas de escritura (revisa los grants existentes de esa tabla). **Commit** `feat(db): tablas de estadísticas`.

---

### Task 2: Leer métricas

**Files:** Create `packages/publishers/src/stats/types.ts`, `stats/instagram.ts`, `stats/facebook.ts`, `stats/tiktok.ts`, tests en `tests/stats/`; Modify `src/zernio/client.ts`, `src/index.ts`, `src/meta/oauth.ts`, `src/instagram/login.ts`.

```ts
export interface PostStat {
  externalId: string; publishedAt: string; caption: string; permalink: string | null
  thumbnailUrl: string | null; mediaType: string | null
  views: number | null; reach: number | null; likes: number | null; comments: number | null
  shares: number | null; saves: number | null; clicks: number | null
  avgWatchMs: number | null; completionRate: number | null; retention: { sec: number; share: number }[] | null
}
export interface AccountDay { followers: number | null; views: number | null; reach: number | null; interactions: number | null }
export interface AccountStats { posts: PostStat[]; today: AccountDay; history?: { day: string; followers: number }[]; warnings: string[] }
```

- **Instagram** (`readInstagramStats(graph, igId, token, since: Date)`): `GET {igId}/media?fields=id,caption,media_type,permalink,thumbnail_url,media_url,timestamp&limit=50&since=<unix>` con paginación hasta 100; por cada una `GET {id}/insights?metric=views,reach,likes,comments,shares,saved`. Cuenta: `GET {igId}?fields=followers_count` y `GET {igId}/insights?metric=views,reach,total_interactions&metric_type=total_value&period=day&since&until` (ayer). Sirve con ambos hosts: el worker pasa el cliente según `isInstagramLogin(meta)`.
- **Facebook** (`readFacebookStats(graph, pageId, token, since)`): `GET {pageId}/published_posts?fields=id,message,permalink_url,full_picture,created_time,shares,comments.summary(true).limit(0)&limit=50&since`; por cada una `GET {id}/insights?metric=post_media_view,post_total_media_view_unique,post_clicks,post_reactions_by_type_total` (`likes` = suma de reacciones). Cuenta: `GET {pageId}?fields=followers_count` y `GET {pageId}/insights?metric=page_media_view,page_post_engagements&period=day&since&until`.
- **TikTok** (`readTikTokStats(zernio, accountId, fromDate)`): en el cliente de Zernio agrega `getAnalytics({ platform, fromDate, page, limit })` y `getFollowerStats(accountId, fromDate)`. Respuesta real: `posts[]` con `publishedAt`, `content`, `thumbnailUrl`, `mediaType` y `platforms[]` (`accountId`, `platformPostId`, `platformPostUrl`, `analytics { views, reach, likes, comments, shares, saves }`), `pagination.pages`; seguidores en `stats[accountId] = [{ date, followers }]`. Filtra por `accountId` y corta en 100.
- **Retención:** TikTok lee `igReelsAvgWatchTime`, `completionRate` y `retentionCurve` (objeto `{ "0": 1, "1": 0.59 }`, ordénalo a arreglo). Instagram pide `ig_reels_avg_watch_time` solo en reels (`media_product_type=REELS`, agrégalo a `fields`). Facebook: revisa la documentación actual de métricas de video; si no hay dato confirmado, deja `null`. No aproximes nada.
- **Reglas comunes:** si una métrica o publicación da error distinto de token (`isMetaTokenError`), se conserva `null` y se agrega a `warnings`; pide por separado el lote cuando Meta rechace el conjunto, para no perder las demás métricas. Un error de token se propaga. Sin dato = `null`, nunca 0.
- **Permisos:** agrega a `META_SCOPES` e `INSTAGRAM_SCOPES` los de la spec, **pero detrás de lo que Meta tenga activo**: es la última tarea del controlador quien despliega esto, en el orden de la spec.

Pruebas MSW: forma de cada respuesta, paginación, tope de 100, métrica rechazada, token vencido propagado, TikTok de otra cuenta filtrado. **Commit** `feat(publishers): leer estadísticas de Instagram, Facebook y TikTok`.

---

### Task 3: Job del worker

**Files:** Create `apps/worker/src/jobs/sync-stats.ts` + test; Modify `apps/worker/src/index.ts`.

`syncStats({ db, readers }, now)`: toma hasta 10 cuentas `status='active'` con `stats_synced_at` nulo o de hace más de 3 horas, la más vieja primero. Por cuenta: lee el token con `readSecret`, llama al lector de su red (TikTok usa el token guardado, que es la llave de Zernio, y `external_id`), hace `upsert` en `post_stats` (conflicto `social_account_id, external_post_id`) y en `account_stats_daily` para el día de hoy en UTC (más `history` si viene), y actualiza `stats_synced_at` y `stats_error` (warnings unidos o null).

Errores: `isMetaTokenError` → `status='needs_reconnect'`; cualquier otro → `stats_error` con el mensaje y `stats_synced_at` igual, sin tocar `status` y sin detener a las demás cuentas. **No** toques el flujo de publicación. Registra `{ name: 'sync-stats', run: every(10 * 60_000, ...) }`.

Pruebas con base falsa: selección por antigüedad, upserts, error de permiso no pausa la cuenta, código 190 sí, una cuenta que falla no frena a otra. **Commit** `feat(worker): sincronizar estadísticas`.

---

### Task 4: Página Estadísticas

**Files:** Create `apps/web/src/lib/stats/summary.ts` + test, `lib/stats/queries.ts`, `app/(app)/estadisticas/page.tsx`, `follower-chart.tsx`; Modify `app/(app)/sidebar.tsx` (NAV tras Pendientes, ícono `ChartNoAxesColumn`), `app/(app)/hoy/page.tsx` o `brands/page.tsx` (enlace en celular, como Equipo: la barra móvil ya está llena), `app/(app)/posts/[postId]/page.tsx`.

- `summary.ts` (puro): `sumPosts` suma ignorando `null` y devuelve `null` si todo es `null`; `interactions = likes + comments + shares + saves`; `dedupeAccounts` quita la misma cuenta ligada a dos marcas (red + `external_id`); `followersDelta(series)`; `topPosts(posts, n)` por vistas, luego interacciones.
- Filtros en la URL: `?marca=&red=&periodo=7|30|90&tab=redes|anuncios`, por defecto 30 días; marca por defecto la del filtro general.
- **Redes:** cuatro tarjetas (`eyebrow` + `text-stat`): Vistas, Alcance, Interacciones, Seguidores con cambio del periodo. `null` se muestra como "—", no como 0. Curva de seguidores en SVG sencillo con tokens del tema (rosa), una serie por cuenta; con menos de 2 puntos: "La curva crece desde hoy". Las tarjetas suman Guardados y Compartidos. Lista de mejores publicaciones (10), ordenable por vistas, guardados, compartidos o vista completa: miniatura con respaldo de ícono de red porque las URL de las redes vencen (`onError`), red, fecha, números y `CopyLink`/enlace. Muestra "Actualizado hace X" y los `stats_error`.
- **Anuncios:** hasta ejecutar el Plan B, `EmptyState` "Conecta tus cuentas publicitarias"; el Plan B la llena.
- **Detalle de publicación:** en cada destino publicado, busca en `post_stats` por `social_account_id` + `external_id` y muestra sus números, incluidos guardados, compartidos, tiempo promedio y vista completa; si hay `retention`, dibuja la curva en SVG (porcentaje que sigue viendo por segundo). Sin fila, nada.
- Revisa oscuro, claro y 375 px. **Commit** `feat(web): página de estadísticas`.

---

### Task 5: Plan B de anuncios

Ejecuta `docs/superpowers/plans/2026-10-26-programador-planeacion-b-meta-ads.md` (en FREELEADS) adaptándolo: la migración va con fecha posterior a `20261101000001`; no agregues de nuevo los permisos; usa los componentes y tokens del rediseño; suma la pestaña Anuncios de `/estadisticas` con el mismo cálculo de `Campaña → Resultados`. El plan se escribió antes de TikTok y del rediseño: ante diferencias, manda el código actual.

---

### Task 6: Salida a producción (controlador con el usuario)

1. El usuario activa los permisos en la app de Meta, guiado.
2. El usuario corre `supabase db push`.
3. Con su permiso: `scripts/deploy.sh 77.42.14.27`.
4. El usuario reconecta sus cuentas y conecta las publicitarias.
5. Prueba real de solo lectura: revisar métricas contra cada red y confirmar `ads_read`, `post_clicks` y `page_post_engagements`.
