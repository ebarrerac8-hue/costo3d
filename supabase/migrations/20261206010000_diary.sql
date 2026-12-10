create table if not exists public.diary_entries (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (char_length(id) between 1 and 100),
  entry_date date not null,
  title text not null check (char_length(trim(title)) between 1 and 120),
  category text not null check (category in (
    'decision', 'idea', 'estrategia', 'aprendizaje', 'politica', 'clientes',
    'incidencia', 'avance', 'reunion', 'meta', 'investigacion', 'pendiente'
  )),
  description text not null check (char_length(trim(description)) between 1 and 6000),
  tags text[] not null default '{}' check (cardinality(tags) <= 12),
  links text[] not null default '{}' check (cardinality(links) <= 8),
  primary key (user_id, id)
);

alter table public.diary_entries enable row level security;
revoke all on table public.diary_entries from public, anon, authenticated;
grant select, insert, update, delete on table public.diary_entries to authenticated;

drop policy if exists diary_entries_owner on public.diary_entries;
create policy diary_entries_owner on public.diary_entries for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
