create or replace function public.restore_costo3d_backup(p_user_id uuid, p_data jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió. Vuelve a iniciar sesión.';
  end if;

  if pg_catalog.jsonb_typeof(p_data) is distinct from 'object'
    or (p_data -> 'schemaVersion') is distinct from '1'::jsonb
    or pg_catalog.jsonb_typeof(p_data -> 'settings') is distinct from 'object'
    or pg_catalog.jsonb_typeof(p_data -> 'preferences') is distinct from 'object'
    or pg_catalog.jsonb_typeof(p_data -> 'filaments') is distinct from 'array'
    or pg_catalog.jsonb_typeof(p_data -> 'projects') is distinct from 'array'
  then
    raise exception using errcode = '22023', message = 'El respaldo no tiene el formato esperado.';
  end if;

  insert into public.settings (user_id, schema_version, data, preferences)
  values (owner_id, 1, p_data -> 'settings', p_data -> 'preferences')
  on conflict (user_id) do update set
    schema_version = excluded.schema_version,
    data = excluded.data,
    preferences = excluded.preferences;

  delete from public.projects where user_id = owner_id;
  delete from public.filaments where user_id = owner_id;

  insert into public.filaments (user_id, id, data)
  select owner_id, item ->> 'id', item
  from pg_catalog.jsonb_array_elements(p_data -> 'filaments') as rows(item);

  insert into public.projects (user_id, id, data)
  select owner_id, item ->> 'id', item
  from pg_catalog.jsonb_array_elements(p_data -> 'projects') as rows(item);
end;
$$;

revoke execute on function public.restore_costo3d_backup(uuid, jsonb) from public, anon;
grant execute on function public.restore_costo3d_backup(uuid, jsonb) to authenticated;
