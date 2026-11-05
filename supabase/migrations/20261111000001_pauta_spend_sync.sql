-- El monitor de gasto solo guarda el mes y los últimos 7 días: una pauta pide a Meta su rango completo.
alter table public.pautas add column spend_synced_at timestamptz;

-- Cambiar fechas o campañas obliga a volver a leer el rango.
create or replace function public.pautas_budget_changed() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.budget is distinct from old.budget then new.budget_changed_at := now(); end if;
  if new.starts_on is distinct from old.starts_on or new.ends_on is distinct from old.ends_on then new.spend_synced_at := null; end if;
  return new;
end $$;

create function public.pauta_campaigns_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.pautas set spend_synced_at = null where id = coalesce(new.pauta_id, old.pauta_id);
  return null;
end $$;
revoke all on function public.pauta_campaigns_changed() from public, anon, authenticated;
create trigger pauta_campaigns_changed after insert or delete on public.pauta_campaigns
  for each row execute function public.pauta_campaigns_changed();
