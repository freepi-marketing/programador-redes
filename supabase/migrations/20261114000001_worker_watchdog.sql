-- Vigilante del worker. El worker anota un latido en cada vuelta; una tarea de la propia base (pg_cron)
-- revisa cada 5 minutos y avisa por Telegram si lleva 10 sin latir. Vive en Supabase para que el aviso
-- llegue aunque el servidor esté apagado.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table public.worker_heartbeat (
  id smallint primary key default 1 check (id = 1),
  last_tick_at timestamptz not null default now(),
  -- Cuándo se avisó que estaba caído (null: no hay aviso abierto) y cuándo volvió a latir después.
  down_alerted_at timestamptz,
  resumed_at timestamptz
);
alter table public.worker_heartbeat enable row level security;
revoke all on public.worker_heartbeat from anon, authenticated;

/** Latido del worker: una fila que se actualiza en cada vuelta. */
create function public.worker_beat() returns void
language sql security definer set search_path = ''
as $$
  insert into public.worker_heartbeat (id, last_tick_at) values (1, now())
  on conflict (id) do update set
    last_tick_at = now(),
    resumed_at = case
      when public.worker_heartbeat.down_alerted_at is not null and public.worker_heartbeat.resumed_at is null then now()
      else public.worker_heartbeat.resumed_at
    end;
$$;

/** Guarda la llave del bot y el chat en el Vault; el worker la manda al arrancar (así sigue al día si cambia). */
create function public.set_watchdog_telegram(p_token text, p_chat_id text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_pair record;
  v_id uuid;
begin
  for v_pair in select * from (values ('watchdog_telegram_token', p_token), ('watchdog_telegram_chat_id', p_chat_id)) as t(name, value) loop
    if coalesce(trim(v_pair.value), '') = '' then
      raise exception 'empty_secret' using errcode = '22023';
    end if;
    select id into v_id from vault.secrets where name = v_pair.name;
    if v_id is null then
      perform vault.create_secret(v_pair.value, v_pair.name, 'Aviso de worker caído');
    elsif (select decrypted_secret from vault.decrypted_secrets where id = v_id) is distinct from v_pair.value then
      perform vault.update_secret(v_id, v_pair.value);
    end if;
  end loop;
end $$;

create function public.watchdog_send(p_text text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_token text := (select decrypted_secret from vault.decrypted_secrets where name = 'watchdog_telegram_token');
  v_chat text := (select decrypted_secret from vault.decrypted_secrets where name = 'watchdog_telegram_chat_id');
begin
  if v_token is null or v_chat is null then return; end if;
  perform net.http_post(
    url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
    body := jsonb_build_object('chat_id', v_chat, 'text', p_text),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
end $$;

/** Un aviso al caer y otro al volver; nunca uno cada 5 minutos. */
create function public.watch_worker() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_hb public.worker_heartbeat;
  v_fmt constant text := 'DD/MM HH24:MI';
  v_tz constant text := 'America/Mexico_City';
begin
  select * into v_hb from public.worker_heartbeat where id = 1;
  if not found then return; end if;

  if v_hb.down_alerted_at is null and v_hb.last_tick_at < now() - interval '10 minutes' then
    perform public.watchdog_send(format(
      '🔴 El worker no da señales desde el %s. Lo programado no está saliendo. Revisa el servidor.',
      to_char(v_hb.last_tick_at at time zone v_tz, v_fmt)
    ));
    update public.worker_heartbeat set down_alerted_at = now(), resumed_at = null where id = 1;
  elsif v_hb.down_alerted_at is not null and v_hb.resumed_at is not null then
    perform public.watchdog_send(format(
      '✅ El worker volvió el %s. Lo pendiente sale en su siguiente vuelta.',
      to_char(v_hb.resumed_at at time zone v_tz, v_fmt)
    ));
    update public.worker_heartbeat set down_alerted_at = null, resumed_at = null where id = 1;
  end if;
end $$;

revoke all on function public.worker_beat(), public.set_watchdog_telegram(text, text), public.watchdog_send(text), public.watch_worker() from public, anon, authenticated;
grant execute on function public.worker_beat(), public.set_watchdog_telegram(text, text) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'watch-worker';
select cron.schedule('watch-worker', '*/5 * * * *', 'select public.watch_worker()');
