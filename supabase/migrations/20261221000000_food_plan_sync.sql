-- Ledger's Food Plan and day types that follow training (docs/ledger-sync.md).

-- Who set a day's day type: you ('manual'), your program ('program'), or aCcountable
-- from the day's training ('training'). Training only changes days you didn't pick.
alter table public.day_assignments add column if not exists source text not null default 'manual';
do $$ begin
  alter table public.day_assignments add constraint day_assignments_source_check
    check (source in ('manual', 'program', 'training'));
exception when duplicate_object then null; end $$;

-- A day's planned meals as groups: the name and time each one was planned with (e.g. a line of
-- Ledger's Food Plan, "08:00 Breakfast: 3 eggs, toast"). The foods are plan_items with the same
-- date and meal.
create table if not exists public.plan_meals (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner', 'snack', 'meal5', 'meal6')),
  name text not null check (char_length(name) between 1 and 80),
  minutes smallint check (minutes between 0 and 1439),
  -- The Ledger line it came from, and that line's text when it was read (to skip unchanged lines).
  ledger_line_id text check (char_length(ledger_line_id) <= 120),
  line_text text check (char_length(line_text) <= 300),
  created_at timestamptz not null default now(),
  primary key (user_id, date, meal)
);

alter table public.plan_meals enable row level security;
do $$ begin
  create policy "plan_meals: read own" on public.plan_meals
    for select to authenticated using ((select auth.uid()) = user_id);
  create policy "plan_meals: insert own" on public.plan_meals
    for insert to authenticated with check ((select auth.uid()) = user_id);
  create policy "plan_meals: update own" on public.plan_meals
    for update to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  create policy "plan_meals: delete own" on public.plan_meals
    for delete to authenticated using ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;
