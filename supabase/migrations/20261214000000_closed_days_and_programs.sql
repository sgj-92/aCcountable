-- Closed days: you've finished logging the day, so its numbers are final (the
-- week balance treats it as done) and you aren't reminded to fill it in.
create table if not exists public.closed_days (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, date)
);

alter table public.closed_days enable row level security;
create policy "closed_days: read own" on public.closed_days
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "closed_days: insert own" on public.closed_days
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "closed_days: delete own" on public.closed_days
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Your program: the weeks you're following, a day type (or several) for each
-- day. It starts on a Monday and repeats when it ends unless `repeats` is off.
-- Upcoming days are given the program's day types up to `applied_through`.
create table if not exists public.programs (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name text not null default 'My program' check (char_length(name) between 1 and 60),
  start_date date not null check (extract(isodow from start_date) = 1),
  weeks smallint not null default 1 check (weeks between 1 and 12),
  repeats boolean not null default true,
  -- weeks × 7 entries, Monday first: each an array of day type ids (empty = nothing set).
  days jsonb not null default '[]' check (jsonb_typeof(days) = 'array'),
  notes text check (char_length(notes) <= 2000),
  applied_through date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.programs enable row level security;
create policy "programs: read own" on public.programs
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "programs: insert own" on public.programs
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "programs: update own" on public.programs
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "programs: delete own" on public.programs
  for delete to authenticated using ((select auth.uid()) = user_id);

create trigger programs_touch_updated_at
  before update on public.programs
  for each row execute function public.touch_updated_at();
