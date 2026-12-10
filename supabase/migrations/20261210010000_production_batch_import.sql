create or replace function public.import_costo3d_production(
  p_user_id uuid, p_rows jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  item record;
  saved integer := 0;
  skipped integer := 0;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió.';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'El lote de impresiones debe ser una lista.';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 20
    or (select count(distinct row ->> 'id') from jsonb_array_elements(p_rows) as rows(row)) <> jsonb_array_length(p_rows)
    or exists (
      select 1 from jsonb_array_elements(p_rows) as rows(row)
      where jsonb_typeof(row -> 'run') is distinct from 'object'
         or jsonb_typeof(row -> 'materials') is distinct from 'array'
    ) then
    raise exception using errcode = '22023', message = 'Incluye de 1 a 20 impresiones con identificadores distintos y sus materiales.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) as rows(row)
    where jsonb_array_length(row -> 'materials') not between 1 and 12) then
    raise exception using errcode = '22023', message = 'Cada impresión debe usar de 1 a 12 lotes de inventario.';
  end if;

  -- Serialize bulk changes within this account and acquire all needed lots
  -- in one order, also used by the single-print function.
  perform pg_advisory_xact_lock(hashtextextended('costo3d:reconcile:' || owner_id::text, 0));
  perform 1 from public.inventory_lots l
    where l.user_id = owner_id and l.id in (
      select (material ->> 'lot_id')::uuid
      from jsonb_array_elements(p_rows) as rows(row)
      cross join lateral jsonb_array_elements(row -> 'materials') as uses(material)
      where not exists (
        select 1 from public.production_runs r where r.user_id = owner_id and r.id = (row ->> 'id')::uuid
      )
    )
    order by l.id for update;

  for item in select * from jsonb_to_recordset(p_rows) as rows(id uuid, run jsonb, materials jsonb)
  loop
    if exists (select 1 from public.production_runs r where r.user_id = owner_id and r.id = item.id) then
      skipped := skipped + 1;
      continue;
    end if;
    perform public.record_costo3d_production(owner_id, item.id, item.run, item.materials);
    saved := saved + 1;
  end loop;
  return jsonb_build_object('saved', saved, 'skipped', skipped);
end;
$$;

revoke execute on function public.import_costo3d_production(uuid,jsonb) from public, anon;
grant execute on function public.import_costo3d_production(uuid,jsonb) to authenticated;
