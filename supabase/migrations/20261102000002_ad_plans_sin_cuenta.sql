-- Sin cuenta publicitaria no hay campaña de Meta: de lo contrario el anuncio ya no se podría guardar.
update public.ad_plans set meta_campaign_id = null, meta_campaign_name = null
  where ad_account_id is null and (meta_campaign_id is not null or meta_campaign_name is not null);

create or replace function public.reset_ad_insights() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.ad_account_id is null then
    new.meta_campaign_id := null;
    new.meta_campaign_name := null;
  end if;
  if new.meta_campaign_id is distinct from old.meta_campaign_id or new.ad_account_id is distinct from old.ad_account_id then
    delete from public.ad_insights_daily where ad_plan_id = new.id;
    delete from public.ad_insights_totals where ad_plan_id = new.id;
    new.insights_synced_at := null;
    new.insights_error := null;
  end if;
  return new;
end $$;
