-- La página de Conexiones muestra el último latido del worker: el equipo lo puede leer, nadie más.
grant select on public.worker_heartbeat to authenticated;
create policy worker_heartbeat_team_read on public.worker_heartbeat for select to authenticated using (public.is_team_member());

-- Si el bot de Telegram está configurado: el worker deja su llave en el Vault al arrancar. Solo dice sí o no.
create function public.telegram_configured() returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_team_member() and exists (select 1 from vault.secrets where name = 'watchdog_telegram_token');
$$;
revoke all on function public.telegram_configured() from public, anon;
grant execute on function public.telegram_configured() to authenticated;
