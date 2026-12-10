-- Adherence-neutral by default: a day over target no longer cuts the rest of the week.
-- On: overs and unders are spread across the days left so the week lands on budget.
alter table public.profiles add column if not exists week_balancing boolean not null default false;
