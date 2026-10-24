-- Las tablas/funciones/secuencias futuras de public no deben quedar abiertas a anon/authenticated:
-- cada migración concede explícitamente lo que necesita.
-- (Los defaults de supabase_admin no se pueden cambiar desde el rol postgres; las migraciones crean objetos como postgres.)
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- authenticated solo necesita select/insert/update/delete; quitar lo heredado de los defaults
revoke truncate, references, trigger on all tables in schema public from authenticated;
