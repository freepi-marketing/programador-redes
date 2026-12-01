-- Etapa 0d. Va sola: un valor nuevo de enum no se puede usar en la misma transacción en que se agrega.
-- removing: el worker la está borrando en la red. removed: ya no está en la red.
alter type public.target_status add value if not exists 'removing';
alter type public.target_status add value if not exists 'removed';
