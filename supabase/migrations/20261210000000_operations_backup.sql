create or replace function public.export_costo3d_operations_backup(p_user_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió. Vuelve a iniciar sesión.';
  end if;

  return jsonb_build_object(
    'settings', (select data from public.settings where user_id = owner_id),
    'preferences', (select preferences from public.settings where user_id = owner_id),
    'schemaVersion', coalesce((select schema_version from public.settings where user_id = owner_id), 1),
    'filaments', coalesce((select jsonb_agg(f.data order by f.id)
      from public.filaments f where f.user_id = owner_id), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(p.data order by p.id)
      from public.projects p where p.user_id = owner_id), '[]'::jsonb),
    'operations', jsonb_build_object(
      'version', 1,
      'lots', coalesce((select jsonb_agg(to_jsonb(l) - 'user_id' order by l.id)
        from public.inventory_lots l where l.user_id = owner_id), '[]'::jsonb),
      'runs', coalesce((select jsonb_agg(to_jsonb(r) - 'user_id' order by r.id)
        from public.production_runs r where r.user_id = owner_id), '[]'::jsonb),
      'movements', coalesce((select jsonb_agg(to_jsonb(m) - 'user_id' order by m.id)
        from public.inventory_movements m where m.user_id = owner_id), '[]'::jsonb)
    )
  );
end;
$$;

-- The app may replace operational rows through this function only; deletes remain
-- unavailable to ordinary signed-in users. Every write uses the authenticated ID.
create or replace function public.restore_costo3d_operations_backup(
  p_user_id uuid, p_data jsonb, p_operations jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió. Vuelve a iniciar sesión.';
  end if;
  if jsonb_typeof(p_operations) is distinct from 'object'
    or (p_operations -> 'version') is distinct from '1'::jsonb
    or jsonb_typeof(p_operations -> 'lots') is distinct from 'array'
    or jsonb_typeof(p_operations -> 'runs') is distinct from 'array'
    or jsonb_typeof(p_operations -> 'movements') is distinct from 'array'
  then
    raise exception using errcode = '22023', message = 'El respaldo de inventario no tiene el formato esperado.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('costo3d:reconcile:' || owner_id::text, 0));
  perform public.restore_costo3d_backup(owner_id, p_data);

  delete from public.inventory_movements where user_id = owner_id;
  delete from public.production_runs where user_id = owner_id;
  delete from public.inventory_lots where user_id = owner_id;

  insert into public.inventory_lots (user_id,id,name,kind,metadata,initial_qty,stock_qty,created_at)
  select owner_id,id,name,kind,metadata,initial_qty,stock_qty,created_at
  from jsonb_populate_recordset(null::public.inventory_lots, p_operations -> 'lots');

  insert into public.production_runs (user_id,id,run_date,name,result,good_qty,minutes,metadata,created_at,canceled_at)
  select owner_id,id,run_date,name,result,good_qty,minutes,metadata,created_at,canceled_at
  from jsonb_populate_recordset(null::public.production_runs, p_operations -> 'runs');

  insert into public.inventory_movements (user_id,id,lot_id,run_id,operation_id,kind,quantity,waste,note,occurred_at)
  select owner_id,id,lot_id,run_id,operation_id,kind,quantity,waste,note,occurred_at
  from jsonb_populate_recordset(null::public.inventory_movements, p_operations -> 'movements');
end;
$$;

revoke execute on function public.export_costo3d_operations_backup(uuid) from public, anon;
grant execute on function public.export_costo3d_operations_backup(uuid) to authenticated;
revoke execute on function public.restore_costo3d_operations_backup(uuid,jsonb,jsonb) from public, anon;
grant execute on function public.restore_costo3d_operations_backup(uuid,jsonb,jsonb) to authenticated;
