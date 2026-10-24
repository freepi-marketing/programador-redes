create function public.vault_store_secret(p_secret text) returns uuid
language plpgsql security definer set search_path = ''
as $$
begin
  return vault.create_secret(p_secret);
end $$;

create function public.vault_read_secret(p_id uuid) returns text
language sql security definer set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where id = p_id;
$$;

create function public.vault_delete_secret(p_id uuid) returns void
language sql security definer set search_path = ''
as $$
  delete from vault.secrets where id = p_id;
$$;

revoke all on function public.vault_store_secret(text) from public, anon, authenticated;
revoke all on function public.vault_read_secret(uuid) from public, anon, authenticated;
revoke all on function public.vault_delete_secret(uuid) from public, anon, authenticated;
grant execute on function public.vault_store_secret(text) to service_role;
grant execute on function public.vault_read_secret(uuid) to service_role;
grant execute on function public.vault_delete_secret(uuid) to service_role;
