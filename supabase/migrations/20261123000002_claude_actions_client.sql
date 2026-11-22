-- El registro de Claude solo lo escriben tokens emitidos a un cliente OAuth (el MCP), y el client_id
-- lo pone la base desde el token: una sesión normal del navegador ya no puede fabricar filas.
alter table public.claude_actions alter column client_id set default (auth.jwt() ->> 'client_id');

revoke insert on public.claude_actions from authenticated;
grant insert (tool, brand_id, entity, args, result, error) on public.claude_actions to authenticated;

drop policy claude_actions_own_insert on public.claude_actions;
create policy claude_actions_own_insert on public.claude_actions for insert to authenticated
  with check (public.is_team_member() and user_id = auth.uid() and client_id is not null);

-- Quitar a alguien del equipo no borra lo que hizo Claude a su nombre (queda user_email).
alter table public.claude_actions alter column user_id drop not null;
alter table public.claude_actions drop constraint claude_actions_user_id_fkey;
alter table public.claude_actions
  add constraint claude_actions_user_id_fkey foreign key (user_id) references auth.users (id) on delete set null;
