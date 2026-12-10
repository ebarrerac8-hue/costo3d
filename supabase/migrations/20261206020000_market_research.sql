create table if not exists public.market_ideas (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (char_length(id) between 1 and 100),
  data jsonb not null check (
    jsonb_typeof(data) = 'object'
    and jsonb_typeof(data -> 'name') is not distinct from 'string'
    and char_length(trim(data ->> 'name')) between 1 and 120
  ),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.market_ideas enable row level security;
revoke all on table public.market_ideas from public, anon, authenticated;
grant select, insert, update, delete on table public.market_ideas to authenticated;

drop policy if exists market_ideas_owner on public.market_ideas;
create policy market_ideas_owner on public.market_ideas for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
