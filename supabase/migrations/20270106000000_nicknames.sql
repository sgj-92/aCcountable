-- Your own names for the people you're connected with (instead of their email), private to you.
create table if not exists public.nicknames (
  owner_id uuid not null references auth.users (id) on delete cascade,
  person_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  updated_at timestamptz not null default now(),
  primary key (owner_id, person_id)
);

alter table public.nicknames enable row level security;

drop policy if exists "Own nicknames" on public.nicknames;
create policy "Own nicknames" on public.nicknames
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

revoke all on public.nicknames from anon;
grant select, insert, update, delete on public.nicknames to authenticated;
