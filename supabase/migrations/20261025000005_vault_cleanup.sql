-- Ningún token queda huérfano en Vault: se borra junto con la fila que lo referencia.
create function public.delete_account_secrets() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from vault.secrets where id in (old.access_token_secret_id, old.refresh_token_secret_id);
  return old;
end $$;
create trigger social_accounts_delete_secrets after delete on public.social_accounts
  for each row execute function public.delete_account_secrets();

create function public.delete_oauth_session_secret() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from vault.secrets where id = old.user_token_secret_id;
  return old;
end $$;
create trigger oauth_sessions_delete_secret after delete on public.oauth_sessions
  for each row execute function public.delete_oauth_session_secret();

revoke all on function public.delete_account_secrets(), public.delete_oauth_session_secret() from public, anon, authenticated;

create function public.purge_expired_oauth_sessions() returns integer
language sql security definer set search_path = ''
as $$
  with deleted as (delete from public.oauth_sessions where expires_at < now() returning 1)
  select count(*)::integer from deleted;
$$;
revoke all on function public.purge_expired_oauth_sessions() from public, anon, authenticated;
grant execute on function public.purge_expired_oauth_sessions() to service_role;
