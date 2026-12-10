create table if not exists public.inventory_lots (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  name text not null check (char_length(trim(name)) between 1 and 120),
  kind text not null check (kind in ('filamento', 'accesorio')),
  metadata jsonb not null check (jsonb_typeof(metadata) = 'object'),
  initial_qty numeric(12,3) not null check (initial_qty >= 0),
  stock_qty numeric(12,3) not null check (stock_qty >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  check (kind <> 'accesorio' or (initial_qty = trunc(initial_qty) and stock_qty = trunc(stock_qty)))
);

create table if not exists public.production_runs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  run_date date not null,
  name text not null check (char_length(trim(name)) between 1 and 120),
  result text not null check (result in ('exitosa', 'fallida', 'experimental')),
  good_qty integer not null check (good_qty >= 0),
  minutes numeric(12,3) not null check (minutes >= 0),
  metadata jsonb not null check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  canceled_at timestamptz,
  primary key (user_id, id),
  check (result <> 'exitosa' or good_qty > 0)
);

create table if not exists public.inventory_movements (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  lot_id uuid not null,
  run_id uuid,
  operation_id uuid not null,
  kind text not null check (kind in ('produccion', 'ajuste', 'reversion')),
  quantity numeric(12,3) not null check (quantity <> 0),
  waste numeric(12,3) not null default 0 check (waste >= 0 and waste <= abs(quantity)),
  note text not null default '' check (char_length(note) <= 300),
  occurred_at timestamptz not null default now(),
  primary key (user_id, id),
  unique (user_id, operation_id, lot_id, kind),
  foreign key (user_id, lot_id) references public.inventory_lots(user_id, id),
  foreign key (user_id, run_id) references public.production_runs(user_id, id),
  check (
    (kind = 'ajuste' and run_id is null and waste = 0 and char_length(trim(note)) > 0)
    or (kind = 'produccion' and run_id is not null and quantity < 0)
    or (kind = 'reversion' and run_id is not null and quantity > 0 and waste = 0)
  )
);

alter table public.inventory_lots enable row level security;
alter table public.production_runs enable row level security;
alter table public.inventory_movements enable row level security;
revoke all on table public.inventory_lots, public.production_runs, public.inventory_movements from public, anon, authenticated;
grant select, insert, update on table public.inventory_lots, public.production_runs to authenticated;
grant select, insert on table public.inventory_movements to authenticated;

drop policy if exists inventory_lots_owner on public.inventory_lots;
create policy inventory_lots_owner on public.inventory_lots for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists production_runs_owner on public.production_runs;
create policy production_runs_owner on public.production_runs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists inventory_movements_owner on public.inventory_movements;
create policy inventory_movements_owner on public.inventory_movements for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create or replace function public.adjust_costo3d_inventory(
  p_user_id uuid, p_operation_id uuid, p_lot_id uuid, p_delta numeric, p_note text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  lot_kind text;
  remaining numeric;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió.';
  end if;
  if p_delta is null or not (abs(p_delta) between 0.001 and 999999999.999)
     or p_delta <> round(p_delta, 3) or p_note is null
     or char_length(trim(p_note)) not between 1 and 300 then
    raise exception using errcode = '22023', message = 'Indica una cantidad válida y el motivo del ajuste.';
  end if;

  select kind, stock_qty into lot_kind, remaining from public.inventory_lots
  where user_id = owner_id and id = p_lot_id for update;
  if not found then
    raise exception using errcode = '22023', message = 'El lote no está disponible.';
  end if;
  if exists (select 1 from public.inventory_movements
    where user_id = owner_id and operation_id = p_operation_id and lot_id = p_lot_id and kind = 'ajuste') then
    return;
  end if;
  if lot_kind = 'accesorio' and p_delta <> trunc(p_delta) then
    raise exception using errcode = '22023', message = 'Los accesorios se ajustan en unidades enteras.';
  end if;
  if remaining + p_delta < 0 then
    raise exception using errcode = '22023', message = 'La cantidad supera las existencias del lote.';
  end if;

  update public.inventory_lots set stock_qty = stock_qty + p_delta
  where user_id = owner_id and id = p_lot_id;
  insert into public.inventory_movements (user_id, lot_id, operation_id, kind, quantity, note)
  values (owner_id, p_lot_id, p_operation_id, 'ajuste', p_delta, trim(p_note));
end;
$$;

create or replace function public.record_costo3d_production(
  p_user_id uuid, p_run_id uuid, p_run jsonb, p_materials jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  material record;
  lot_kind text;
  remaining numeric;
  affected integer;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió.';
  end if;
  if jsonb_typeof(p_run) is distinct from 'object'
     or jsonb_typeof(p_materials) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'La impresión o sus materiales tienen un formato inválido.';
  end if;
  if jsonb_array_length(p_materials) not between 1 and 12
     or (select count(distinct item ->> 'lot_id') from jsonb_array_elements(p_materials) as materials(item))
        <> jsonb_array_length(p_materials) then
    raise exception using errcode = '22023', message = 'Selecciona de 1 a 12 lotes distintos.';
  end if;

  insert into public.production_runs (user_id, id, run_date, name, result, good_qty, minutes, metadata)
  values (owner_id, p_run_id, (p_run ->> 'run_date')::date, p_run ->> 'name', p_run ->> 'result',
          (p_run ->> 'good_qty')::integer, (p_run ->> 'minutes')::numeric, p_run -> 'metadata')
  on conflict (user_id, id) do nothing;
  get diagnostics affected = row_count;
  if affected = 0 then return; end if;

  -- Lock in the same order for concurrent prints using more than one lot.
  for material in
    select * from jsonb_to_recordset(p_materials) as rows(lot_id uuid, quantity numeric, waste numeric) order by lot_id
  loop
    select kind, stock_qty into lot_kind, remaining
    from public.inventory_lots where user_id = owner_id and id = material.lot_id for update;
    if not found then
      raise exception using errcode = '22023', message = 'Uno de los lotes no está disponible.';
    end if;
    if material.quantity is null or not (material.quantity between 0.001 and 999999999.999)
       or material.quantity <> round(material.quantity, 3)
       or material.waste is null or not (material.waste between 0 and material.quantity)
       or material.waste <> round(material.waste, 3)
       or (lot_kind = 'accesorio' and (material.quantity <> trunc(material.quantity) or material.waste <> trunc(material.waste))) then
      raise exception using errcode = '22023', message = 'Revisa el consumo real y el desperdicio.';
    end if;
    if material.quantity > remaining then
      raise exception using errcode = '22023', message = 'El consumo supera las existencias de uno de los lotes.';
    end if;
    update public.inventory_lots set stock_qty = stock_qty - material.quantity
    where user_id = owner_id and id = material.lot_id;
    insert into public.inventory_movements (user_id, lot_id, run_id, operation_id, kind, quantity, waste)
    values (owner_id, material.lot_id, p_run_id, p_run_id, 'produccion', -material.quantity, material.waste);
  end loop;
end;
$$;

create or replace function public.cancel_costo3d_production(p_user_id uuid, p_run_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  recorded_cancel timestamptz;
  material record;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió.';
  end if;
  select canceled_at into recorded_cancel from public.production_runs
  where user_id = owner_id and id = p_run_id for update;
  if not found then
    raise exception using errcode = '22023', message = 'La impresión no está disponible.';
  end if;
  if recorded_cancel is not null then return; end if;

  for material in
    select lot_id, quantity from public.inventory_movements
    where user_id = owner_id and run_id = p_run_id and kind = 'produccion' order by lot_id
  loop
    update public.inventory_lots set stock_qty = stock_qty - material.quantity
    where user_id = owner_id and id = material.lot_id;
    insert into public.inventory_movements (user_id, lot_id, run_id, operation_id, kind, quantity, note)
    values (owner_id, material.lot_id, p_run_id, p_run_id, 'reversion', -material.quantity, 'Impresión anulada');
  end loop;
  update public.production_runs set canceled_at = now() where user_id = owner_id and id = p_run_id;
end;
$$;

revoke execute on function public.adjust_costo3d_inventory(uuid, uuid, uuid, numeric, text) from public, anon;
revoke execute on function public.record_costo3d_production(uuid, uuid, jsonb, jsonb) from public, anon;
revoke execute on function public.cancel_costo3d_production(uuid, uuid) from public, anon;
grant execute on function public.adjust_costo3d_inventory(uuid, uuid, uuid, numeric, text) to authenticated;
grant execute on function public.record_costo3d_production(uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.cancel_costo3d_production(uuid, uuid) to authenticated;
