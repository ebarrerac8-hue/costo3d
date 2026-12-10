create table public.settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  schema_version integer not null default 1 check (schema_version > 0),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  preferences jsonb not null default '{"theme":"system"}'::jsonb
    check (jsonb_typeof(preferences) = 'object')
);

-- Keep the original IDs and snapshots so existing backups can be restored as-is.
create table public.filaments (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (id <> ''),
  data jsonb not null check (
    jsonb_typeof(data) = 'object' and (data ->> 'id') is not distinct from id
  ),
  primary key (user_id, id)
);

create table public.projects (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (id <> ''),
  data jsonb not null check (
    jsonb_typeof(data) = 'object' and (data ->> 'id') is not distinct from id
  ),
  primary key (user_id, id)
);

alter table public.settings enable row level security;
alter table public.filaments enable row level security;
alter table public.projects enable row level security;

revoke all on table public.settings, public.filaments, public.projects from public, anon, authenticated;
grant select, insert, update, delete on table public.settings, public.filaments, public.projects to authenticated;

create policy settings_owner on public.settings for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy filaments_owner on public.filaments for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy projects_owner on public.projects for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
