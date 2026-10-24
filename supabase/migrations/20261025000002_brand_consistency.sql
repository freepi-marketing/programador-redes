-- Una publicación, sus cuentas destino y sus medios siempre pertenecen a la misma marca.
alter table public.social_accounts add constraint social_accounts_id_brand_key unique (id, brand_id);
alter table public.posts add constraint posts_id_brand_key unique (id, brand_id);
alter table public.media_assets add constraint media_assets_id_brand_key unique (id, brand_id);

alter table public.post_targets add column brand_id uuid not null;
alter table public.post_targets
  drop constraint post_targets_post_id_fkey,
  drop constraint post_targets_social_account_id_fkey,
  add constraint post_targets_id_brand_key unique (id, brand_id),
  add constraint post_targets_post_brand_fkey
    foreign key (post_id, brand_id) references public.posts (id, brand_id) on delete cascade,
  add constraint post_targets_account_brand_fkey
    foreign key (social_account_id, brand_id) references public.social_accounts (id, brand_id) on delete cascade;

alter table public.post_target_media add column brand_id uuid not null;
alter table public.post_target_media
  drop constraint post_target_media_post_target_id_fkey,
  drop constraint post_target_media_media_asset_id_fkey,
  add constraint post_target_media_target_brand_fkey
    foreign key (post_target_id, brand_id) references public.post_targets (id, brand_id) on delete cascade,
  -- Diferida: se revisa al confirmar la transacción, así que borrar una marca entera (cuya cascada borra ambos lados) funciona, pero borrar un medio en uso falla.
  add constraint post_target_media_asset_brand_fkey
    foreign key (media_asset_id, brand_id) references public.media_assets (id, brand_id) deferrable initially deferred;
