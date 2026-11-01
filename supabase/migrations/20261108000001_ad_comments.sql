-- Publicaciones de anuncios: entran al flujo normal de comentarios con una marca.
alter table public.comment_posts
  add column is_ad boolean not null default false,
  add column ad_name text,
  -- Última vez que un anuncio la mostró: pasados 7 días se deja de pedir directo.
  add column ad_seen_at timestamptz,
  add column ad_checked_at timestamptz,
  -- Meta no la deja leer: descansa hasta entonces.
  add column ad_unreadable_until timestamptz;
create index comment_posts_ads on public.comment_posts (social_account_id) where is_ad;

-- Caché por anuncio: el creativo casi no cambia y así no se vuelve a preguntar.
create table public.ad_post_links (
  ad_account_external_id text not null,
  ad_id text not null,
  ad_name text not null default '',
  effective_status text,
  created_time timestamptz,
  story_id text,
  instagram_media_id text,
  instagram_user_id text,
  mapping text not null check (mapping in ('ok', 'no_id', 'no_account')),
  has_recent_spend boolean not null default false,
  checked_at timestamptz not null default now(),
  primary key (ad_account_external_id, ad_id)
);

create table public.ad_post_scans (
  ad_account_external_id text primary key,
  scanned_at timestamptz,
  spend_checked_at timestamptz,
  ads_ok integer not null default 0,
  ads_no_id integer not null default 0,
  ads_no_account integer not null default 0,
  error text
);

alter table public.ad_post_links enable row level security;
alter table public.ad_post_scans enable row level security;
create policy ad_post_links_team_read on public.ad_post_links for select to authenticated using (public.is_team_member());
create policy ad_post_scans_team_read on public.ad_post_scans for select to authenticated using (public.is_team_member());
grant all on public.ad_post_links, public.ad_post_scans to service_role;
grant select on public.ad_post_links, public.ad_post_scans to authenticated;

create or replace view public.telegram_pending_comments with (security_invoker = true) as
select *
from (
  select distinct on (a.network, a.external_id, c.external_comment_id)
    c.id,
    a.network::text || ':' || a.external_id || ':' || c.external_comment_id as entity,
    c.commented_at, c.author_name, c.text,
    public.telegram_brands(a.network, a.external_id) as brand,
    a.network::text as network, a.display_name as account, a.external_id,
    p.ad_name
  from public.post_comments c
  join public.social_accounts a on a.id = c.social_account_id
  left join public.comment_posts p on p.social_account_id = c.social_account_id and p.external_post_id = c.external_post_id and p.is_ad
  where c.notified_at is null and not c.is_own
  order by a.network, a.external_id, c.external_comment_id, a.id
) p
where not exists (select 1 from public.notifications_sent n where n.kind = 'comment' and n.entity = p.entity and n.threshold = 0);
