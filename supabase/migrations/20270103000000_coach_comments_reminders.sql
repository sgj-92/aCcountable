-- 1. A coach can comment on a client's day without giving a verdict (a review needs one or both).
alter table public.day_reviews alter column verdict drop not null;
alter table public.day_reviews drop constraint if exists day_reviews_verdict_or_comment;
alter table public.day_reviews add constraint day_reviews_verdict_or_comment check (verdict is not null or comment is not null);

-- 2. A coach's reminder to check in with a client: a time of day and the weekdays it repeats on
--    (1 = Monday … 7 = Sunday). Each of the coach's phones schedules it as a local notification.
--    Only the coach reads or writes it, and only while the coach link exists.
create table if not exists public.coach_reminders (
  coach_id uuid not null references auth.users (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  at_time text not null check (at_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  days smallint[] not null default '{1,2,3,4,5,6,7}'
    check (cardinality(days) between 1 and 7 and days <@ '{1,2,3,4,5,6,7}'::smallint[]),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (coach_id, owner_id)
);

alter table public.coach_reminders enable row level security;

drop policy if exists "Coach manages own reminders" on public.coach_reminders;
create policy "Coach manages own reminders" on public.coach_reminders
  for all to authenticated
  using (
    (select auth.uid()) = coach_id
    and exists (select 1 from public.coach_links l where l.owner_id = coach_reminders.owner_id and l.coach_id = coach_reminders.coach_id)
  )
  with check (
    (select auth.uid()) = coach_id
    and exists (select 1 from public.coach_links l where l.owner_id = coach_reminders.owner_id and l.coach_id = coach_reminders.coach_id)
  );

revoke all on public.coach_reminders from anon;
grant select, insert, update, delete on public.coach_reminders to authenticated;
