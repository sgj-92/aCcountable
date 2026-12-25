-- Water: how much you've drunk each day (a running total, in ml), and your daily goal.
create table if not exists public.water_logs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  ml integer not null default 0 check (ml between 0 and 20000),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);

alter table public.water_logs enable row level security;

drop policy if exists "Own water" on public.water_logs;
create policy "Own water" on public.water_logs
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter table public.profiles add column if not exists water_target_ml integer not null default 2500;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_water_target_ml_check') then
    alter table public.profiles add constraint profiles_water_target_ml_check check (water_target_ml between 500 and 8000);
  end if;
end $$;

-- Adds to (or, with a negative amount, takes from) a day's total, never below nothing: one call,
-- so taps from two places can't overwrite each other. Returns the new total.
create or replace function public.add_water(p_date date, p_ml integer)
returns integer
language sql
security invoker
set search_path = ''
as $$
  insert into public.water_logs (user_id, date, ml)
  values (auth.uid(), p_date, greatest(0, least(20000, p_ml)))
  on conflict (user_id, date) do update
    set ml = greatest(0, least(20000, public.water_logs.ml + p_ml)), updated_at = now()
  returning ml;
$$;

revoke all on function public.add_water(date, integer) from public;
grant execute on function public.add_water(date, integer) to authenticated;
