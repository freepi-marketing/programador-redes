-- Columnas de medición de medios. La migración de R2 las agrega con "add column" simple y corre ANTES que esta
-- en un reset limpio, por eso aquí "if not exists".
alter table public.media_assets
  add column if not exists probe_attempts integer not null default 0,
  add column if not exists next_probe_at timestamptz not null default now();

-- Reclamo de trabajos para el worker. FOR UPDATE SKIP LOCKED: dos workers nunca toman el mismo.
-- El "lease" mueve next_attempt_at al futuro: si el worker muere a la mitad, el trabajo se vuelve a tomar al vencer.
create function public.claim_due_targets(p_limit integer, p_lease interval default interval '10 minutes')
returns setof public.post_targets
language sql security definer set search_path = ''
as $$
  update public.post_targets t
    set status = 'publishing', next_attempt_at = now() + p_lease
    where t.id in (
      select id from public.post_targets
      where status in ('scheduled', 'publishing') and next_attempt_at <= now()
      order by next_attempt_at
      for update skip locked
      limit p_limit
    )
    returning t.*;
$$;

-- Lo programado que nunca se intentó y lleva más de p_grace de atraso (p. ej. el worker estuvo caído),
-- y lo que no se aprobó antes de su hora, pasa a "vencido" para no publicar fuera de tiempo.
create function public.expire_overdue_targets(p_grace interval default interval '2 hours')
returns setof public.post_targets
language sql security definer set search_path = ''
as $$
  update public.post_targets t
    set status = 'expired',
        next_attempt_at = null,
        last_error = case
          when t.status = 'pending_approval' then 'No se aprobó antes de la hora programada.'
          else 'No se publicó a tiempo (más de 2 h de atraso).'
        end
    where (t.status = 'scheduled' and t.attempts = 0 and t.checkpoint is null and t.next_attempt_at < now() - p_grace)
       or (t.status = 'pending_approval'
           and exists (select 1 from public.posts p where p.id = t.post_id and p.scheduled_at < now()))
    returning t.*;
$$;

create function public.claim_media_to_probe(p_limit integer, p_lease interval default interval '10 minutes')
returns table (id uuid, kind public.media_kind, storage_path text, probe_attempts integer)
language sql security definer set search_path = ''
as $$
  update public.media_assets m
    set next_probe_at = now() + p_lease
    where m.id in (
      select a.id from public.media_assets a
      where a.uploaded_at is not null and a.probed_at is null and a.probe_error is null and a.next_probe_at <= now()
      order by a.next_probe_at
      for update skip locked
      limit p_limit
    )
    returning m.id, m.kind, m.storage_path, m.probe_attempts;
$$;

revoke all on function public.claim_due_targets(integer, interval), public.expire_overdue_targets(interval),
  public.claim_media_to_probe(integer, interval) from public, anon, authenticated;
grant execute on function public.claim_due_targets(integer, interval), public.expire_overdue_targets(interval),
  public.claim_media_to_probe(integer, interval) to service_role;
