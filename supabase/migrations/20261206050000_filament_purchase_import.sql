create or replace function public.import_costo3d_filaments(p_user_id uuid, p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  item record;
  profile_id text;
  grams numeric;
  saved_profiles integer := 0;
  saved_lots integer := 0;
  affected integer;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió.';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'El lote debe ser una lista.';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 60
    or (select count(distinct row -> 'profile' ->> 'id') from jsonb_array_elements(p_rows) as rows(row))
      <> jsonb_array_length(p_rows) then
    raise exception using errcode = '22023', message = 'Se necesitan de 1 a 60 perfiles con identificadores distintos.';
  end if;

  for item in
    select * from jsonb_to_recordset(p_rows) as rows(profile jsonb, lot jsonb) order by profile ->> 'id'
  loop
    profile_id := item.profile ->> 'id';
    grams := (item.profile ->> 'spoolWeightGrams')::numeric;
    if jsonb_typeof(item.profile) is distinct from 'object'
      or jsonb_typeof(item.profile -> 'brand') is distinct from 'string'
      or jsonb_typeof(item.profile -> 'name') is distinct from 'string'
      or jsonb_typeof(item.profile -> 'color') is distinct from 'string'
      or jsonb_typeof(item.profile -> 'createdAt') is distinct from 'string'
      or jsonb_typeof(item.profile -> 'updatedAt') is distinct from 'string'
      or coalesce(profile_id, '') = ''
      or grams is null or not (grams between 0.001 and 999999999.999)
      or item.profile ->> 'type' is null
      or (item.profile ->> 'type') not in ('PLA', 'PETG', 'TPU', 'PLA-CF', 'PETG-CF', 'Otro')
      or jsonb_typeof(item.profile -> 'spoolPrice') is distinct from 'number'
      or jsonb_typeof(item.profile -> 'shippingAndTaxes') is distinct from 'number'
      or not ((item.profile ->> 'spoolPrice')::numeric between 0 and 999999999.999)
      or not ((item.profile ->> 'shippingAndTaxes')::numeric between 0 and 999999999.999)
    then
      raise exception using errcode = '22023', message = 'Un perfil de filamento tiene datos inválidos.';
    end if;

    insert into public.filaments (user_id, id, data) values (owner_id, profile_id, item.profile)
    on conflict (user_id, id) do nothing;
    get diagnostics affected = row_count;
    saved_profiles := saved_profiles + affected;

    if item.lot is not null then
      if jsonb_typeof(item.lot) is distinct from 'object'
        or jsonb_typeof(item.lot -> 'metadata') is distinct from 'object'
        or (item.lot -> 'metadata' ->> 'filamentId') is distinct from profile_id
        or jsonb_typeof(item.lot -> 'stockQty') is distinct from 'number'
        or not ((item.lot ->> 'stockQty')::numeric between 0 and grams)
      then
        raise exception using errcode = '22023', message = 'Un lote tiene una existencia inválida.';
      end if;
      insert into public.inventory_lots (user_id, id, name, kind, metadata, initial_qty, stock_qty)
      values (owner_id, (item.lot ->> 'id')::uuid, item.lot ->> 'name', 'filamento',
        item.lot -> 'metadata', grams, (item.lot ->> 'stockQty')::numeric)
      on conflict (user_id, id) do nothing;
      get diagnostics affected = row_count;
      saved_lots := saved_lots + affected;
    end if;
  end loop;

  return jsonb_build_object('profiles', saved_profiles, 'lots', saved_lots);
end;
$$;

revoke execute on function public.import_costo3d_filaments(uuid, jsonb) from public, anon;
grant execute on function public.import_costo3d_filaments(uuid, jsonb) to authenticated;
