-- A day's meals listed without amounts ("Lunch: chicken, rice, broccoli"). Each becomes a group
-- on Today (group_id matches food_entries.group_id), filled with real foods as they're eaten.
create table public.meal_outlines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  position integer not null default 0,
  name text not null check (char_length(name) between 1 and 200),
  -- The foods it was listed with, as typed (no amounts).
  foods text[] not null default '{}' check (cardinality(foods) <= 30),
  -- When it's planned for, minutes after midnight, if a time was given.
  eaten_at smallint check (eaten_at between 0 and 1439),
  group_id text not null check (char_length(group_id) <= 64),
  created_at timestamptz not null default now()
);

create index meal_outlines_user_date on public.meal_outlines (user_id, date);

alter table public.meal_outlines enable row level security;

create policy "outlines: read own" on public.meal_outlines
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "outlines: insert own" on public.meal_outlines
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "outlines: update own" on public.meal_outlines
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "outlines: delete own" on public.meal_outlines
  for delete to authenticated using ((select auth.uid()) = user_id);
