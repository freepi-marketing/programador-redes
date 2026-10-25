-- "Revisar": no sabemos si la publicación salió. Va en su propia migración porque un valor nuevo
-- de un enum no se puede usar en la misma transacción en que se crea.
alter type public.target_status add value 'needs_review';
