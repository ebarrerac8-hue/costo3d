create table if not exists public.market_imports (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  imported_at timestamptz not null default now(),
  inserted integer not null check (inserted >= 0),
  updated integer not null check (updated >= 0),
  skipped integer not null check (skipped >= 0),
  primary key (user_id, id)
);

alter table public.market_imports enable row level security;
revoke all on table public.market_imports from public, anon, authenticated;
grant select, insert on table public.market_imports to authenticated;

drop policy if exists market_imports_owner on public.market_imports;
create policy market_imports_owner on public.market_imports for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.import_market_ideas(
  p_user_id uuid, p_batch_id uuid, p_rows jsonb, p_update_existing boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  batch public.market_imports%rowtype;
  item record;
  affected integer;
  inserted_count integer := 0;
  updated_count integer := 0;
  skipped_count integer := 0;
  imported_at_value timestamptz;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'La sesión cambió. Vuelve a iniciar sesión.';
  end if;
  if pg_catalog.jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'El lote debe ser una lista.';
  end if;
  if pg_catalog.jsonb_array_length(p_rows) not between 1 and 200
    or (select count(distinct row ->> 'id') from pg_catalog.jsonb_array_elements(p_rows) as rows(row))
      <> pg_catalog.jsonb_array_length(p_rows)
  then
    raise exception using errcode = '22023', message = 'El lote debe contener de 1 a 200 fichas con identificadores distintos.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text, 31037));
  select * into batch from public.market_imports where user_id = owner_id and id = p_batch_id;
  if found then
    return pg_catalog.jsonb_build_object('id', batch.id, 'imported_at', batch.imported_at,
      'inserted', batch.inserted, 'updated', batch.updated, 'skipped', batch.skipped);
  end if;

  for item in
    select * from pg_catalog.jsonb_to_recordset(p_rows) as rows(id text, data jsonb, expected_updated_at timestamptz) order by id
  loop
    if item.expected_updated_at is not null then
      if not coalesce(p_update_existing, false) then
        skipped_count := skipped_count + 1;
        continue;
      end if;
      update public.market_ideas
        set data = item.data, updated_at = pg_catalog.clock_timestamp()
        where user_id = owner_id and id = item.id and updated_at = item.expected_updated_at;
      get diagnostics affected = row_count;
      if affected = 0 then
        raise exception using errcode = '40001', message = 'Una ficha cambió después de la vista previa. Vuelve a revisar el lote.';
      end if;
      updated_count := updated_count + 1;
    else
      insert into public.market_ideas (user_id, id, data)
      values (owner_id, item.id, item.data)
      on conflict (user_id, id) do nothing;
      get diagnostics affected = row_count;
      inserted_count := inserted_count + affected;
      skipped_count := skipped_count + 1 - affected;
    end if;
  end loop;

  insert into public.market_imports (user_id, id, inserted, updated, skipped)
  values (owner_id, p_batch_id, inserted_count, updated_count, skipped_count)
  returning imported_at into imported_at_value;
  return pg_catalog.jsonb_build_object('id', p_batch_id, 'imported_at', imported_at_value,
    'inserted', inserted_count, 'updated', updated_count, 'skipped', skipped_count);
end;
$$;

revoke execute on function public.import_market_ideas(uuid, uuid, jsonb, boolean) from public, anon;
grant execute on function public.import_market_ideas(uuid, uuid, jsonb, boolean) to authenticated;
