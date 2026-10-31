alter table public.social_accounts
  add column comments_synced_at timestamptz,
  add column comments_error text;

-- Último conteo leído de cada publicación: solo se piden comentarios donde cambió.
create table public.comment_posts (
  social_account_id uuid not null,
  brand_id uuid not null references public.brands (id) on delete cascade,
  external_post_id text not null,
  published_at timestamptz not null,
  caption text not null default '',
  permalink text,
  thumbnail_url text,
  seen_count bigint,
  primary key (social_account_id, external_post_id),
  foreign key (social_account_id, brand_id) references public.social_accounts (id, brand_id) on delete cascade
);

create table public.post_comments (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null,
  brand_id uuid not null references public.brands (id) on delete cascade,
  external_comment_id text not null,
  external_post_id text not null,
  parent_external_id text,
  -- null = la red no dijo quién fue.
  author_name text,
  text text not null default '',
  commented_at timestamptz not null,
  is_own boolean not null default false,
  status text not null default 'new' check (status in ('new', 'read', 'answered')),
  replied_at timestamptz,
  replied_by uuid references auth.users (id) on delete set null,
  -- Mientras está puesta, otro envío no sale; si el resultado fue ambiguo se queda hasta que venza.
  reply_claimed_at timestamptz,
  -- null = falta avisar (notificador de Telegram, fase siguiente).
  notified_at timestamptz,
  synced_at timestamptz not null default now(),
  unique (social_account_id, external_comment_id),
  foreign key (social_account_id, brand_id) references public.social_accounts (id, brand_id) on delete cascade
);
create index post_comments_brand_time on public.post_comments (brand_id, commented_at desc);
create index post_comments_time on public.post_comments (commented_at desc);
create index post_comments_post on public.post_comments (social_account_id, external_post_id);
create index post_comments_new on public.post_comments (commented_at desc) where status = 'new' and not is_own;
create index post_comments_unnotified on public.post_comments (commented_at) where notified_at is null and not is_own;

alter table public.comment_posts enable row level security;
alter table public.post_comments enable row level security;
create policy comment_posts_team_read on public.comment_posts for select to authenticated using (public.is_team_member());
create policy post_comments_team_read on public.post_comments for select to authenticated using (public.is_team_member());
grant all on public.comment_posts, public.post_comments to service_role;
grant select on public.comment_posts, public.post_comments to authenticated;

-- Lo único que el equipo cambia directo: un comentario nuevo pasa a leído.
create function public.mark_comment_read(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_team_member() then
    raise exception 'not_team_member' using errcode = '42501';
  end if;
  update public.post_comments set status = 'read' where id = p_id and status = 'new';
end $$;

revoke all on function public.mark_comment_read(uuid) from public, anon;
grant execute on function public.mark_comment_read(uuid) to authenticated;
