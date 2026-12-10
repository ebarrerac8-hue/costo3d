create or replace function public.count_costo3d_inventory(
  p_user_id uuid, p_operation_id uuid, p_lot_id uuid, p_expected numeric, p_count numeric, p_note text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  current_qty numeric;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió.';
  end if;
  if p_count is null or not (p_count between 0 and 999999999.999) or p_count <> round(p_count, 3) then
    raise exception using errcode = '22023', message = 'Indica un saldo válido.';
  end if;
  select stock_qty into current_qty from public.inventory_lots
  where user_id = owner_id and id = p_lot_id for update;
  if not found then
    raise exception using errcode = '22023', message = 'La bobina ya no está disponible.';
  end if;
  if exists (select 1 from public.inventory_movements
    where user_id = owner_id and operation_id = p_operation_id and lot_id = p_lot_id and kind = 'ajuste') then
    return;
  end if;
  if current_qty is distinct from p_expected then
    raise exception using errcode = '22023', message = 'El saldo cambió. Recarga el inventario antes de ajustarlo.';
  end if;
  if current_qty <> p_count then
    perform public.adjust_costo3d_inventory(owner_id, p_operation_id, p_lot_id, p_count - current_qty, p_note);
  end if;
end;
$$;

create or replace function public.reconcile_costo3d_filament_stock(
  p_user_id uuid, p_run_id uuid, p_run jsonb, p_rows jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  project_id text := p_run -> 'metadata' ->> 'projectId';
  row_data record;
  locked_lot public.inventory_lots%rowtype;
  profile_data jsonb;
  capacity numeric;
  materials jsonb := '[]'::jsonb;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió.';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Selecciona las bobinas que se van a registrar.';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 60
    or (select count(distinct item ->> 'profile_id') from jsonb_array_elements(p_rows) as rows(item)) <> jsonb_array_length(p_rows)
    or (select count(distinct item ->> 'lot_id') from jsonb_array_elements(p_rows) as rows(item)) <> jsonb_array_length(p_rows)
  then
    raise exception using errcode = '22023', message = 'Cada perfil y bobina debe aparecer una sola vez.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('costo3d:reconcile:' || owner_id::text, 0));
  perform 1 from public.projects where user_id = owner_id and id = project_id for update;
  if not found then
    raise exception using errcode = '22023', message = 'El proyecto ya no está disponible.';
  end if;
  if exists (select 1 from public.production_runs where user_id = owner_id and id = p_run_id
    and metadata ->> 'projectId' = project_id) then
    return;
  end if;
  if exists (select 1 from public.production_runs where user_id = owner_id
    and metadata ->> 'projectId' = project_id and canceled_at is null) then
    raise exception using errcode = '22023', message = 'El proyecto ya tiene una impresión registrada. Revisa su historial.';
  end if;

  -- Acquire lot row locks in the same order used by printing and canceling.
  for row_data in
    select * from jsonb_to_recordset(p_rows) as rows(
      profile_id text, lot_id uuid, mode text, expected_stock numeric, expected_initial numeric, used numeric
    ) order by lot_id
  loop
    select data into profile_data from public.filaments where user_id = owner_id and id = row_data.profile_id;
    if not found then
      raise exception using errcode = '22023', message = 'Falta uno de los perfiles seleccionados.';
    end if;
    capacity := (profile_data ->> 'spoolWeightGrams')::numeric;
    if capacity is null or not (capacity between 0.001 and 999999999.999) or capacity <> round(capacity, 3)
      or row_data.used is null or not (row_data.used between 0 and 999999999.999)
      or row_data.used <> round(row_data.used, 3) or row_data.mode is null
      or row_data.mode not in ('new', 'keep', 'repair') then
      raise exception using errcode = '22023', message = 'Revisa el peso y el consumo de las bobinas.';
    end if;

    if row_data.mode = 'new' then
      if exists (select 1 from public.inventory_lots where user_id = owner_id and kind = 'filamento'
        and metadata ->> 'filamentId' = row_data.profile_id) then
        raise exception using errcode = '22023', message = 'Ya existe una bobina de este perfil. Vuelve a cargar la vista previa.';
      end if;
      insert into public.inventory_lots (user_id,id,kind,name,metadata,initial_qty,stock_qty)
      values (owner_id,row_data.lot_id,'filamento',
        left(trim(concat_ws(' ', profile_data ->> 'brand', profile_data ->> 'name')),120),
        jsonb_build_object('filamentId',row_data.profile_id,'brand',profile_data ->> 'brand',
          'material',profile_data ->> 'type','color',profile_data ->> 'color','supplier','','acquiredOn','',
          'price',case when profile_data ? 'actualSpoolCost' then profile_data -> 'actualSpoolCost'
            else profile_data -> 'spoolPrice' end),
        capacity,capacity);
    else
      select * into locked_lot from public.inventory_lots
      where user_id = owner_id and id = row_data.lot_id for update;
      if not found or locked_lot.kind <> 'filamento'
        or (locked_lot.metadata ->> 'filamentId') is distinct from row_data.profile_id
        or locked_lot.stock_qty is distinct from row_data.expected_stock
        or locked_lot.initial_qty is distinct from row_data.expected_initial then
        raise exception using errcode = '22023', message = 'Una bobina cambió. Vuelve a cargar la vista previa.';
      end if;
      if row_data.mode = 'repair' then
        if locked_lot.initial_qty = capacity
          or exists (select 1 from public.inventory_movements where user_id = owner_id
              and lot_id = row_data.lot_id and kind in ('produccion','reversion')) then
          raise exception using errcode = '22023', message = 'La bobina tiene un saldo válido o movimientos de producción. Revísala en Inventario.';
        end if;
        if locked_lot.stock_qty > capacity then
          perform public.adjust_costo3d_inventory(owner_id,p_run_id,row_data.lot_id,
            capacity - locked_lot.stock_qty,'Corrección del peso inicial de la bobina');
        end if;
        update public.inventory_lots set initial_qty = capacity
        where user_id = owner_id and id = row_data.lot_id;
      end if;
    end if;

    if row_data.used > 0 then
      materials := materials || jsonb_build_array(jsonb_build_object(
        'lot_id',row_data.lot_id,'quantity',row_data.used,'waste',0));
    end if;
  end loop;

  perform public.record_costo3d_production(owner_id,p_run_id,p_run,materials);
end;
$$;

revoke execute on function public.count_costo3d_inventory(uuid,uuid,uuid,numeric,numeric,text) from public, anon;
grant execute on function public.count_costo3d_inventory(uuid,uuid,uuid,numeric,numeric,text) to authenticated;
revoke execute on function public.reconcile_costo3d_filament_stock(uuid,uuid,jsonb,jsonb) from public, anon;
grant execute on function public.reconcile_costo3d_filament_stock(uuid,uuid,jsonb,jsonb) to authenticated;
