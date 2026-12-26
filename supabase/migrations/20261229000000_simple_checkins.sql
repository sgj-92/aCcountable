-- The simple version of the app: a short daily check-in (how eating went, training or a rest
-- day, a line about each) instead of the full diary, shared with the people you share with.
alter table public.profiles add column if not exists simple_mode boolean not null default false;

create table if not exists public.day_checkins (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  eating text check (eating in ('on', 'mostly', 'off')),
  eating_note text check (char_length(eating_note) between 1 and 500),
  rest boolean not null default false,
  training_note text check (char_length(training_note) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Set by the coach function once the people you share with have been told (once a day).
  notified_at timestamptz,
  primary key (user_id, date)
);

alter table public.day_checkins enable row level security;

drop policy if exists "Own check-ins" on public.day_checkins;
create policy "Own check-ins" on public.day_checkins
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- You write everything but notified_at (the people you share with read it through the coach
-- and groups functions).
revoke insert, update on public.day_checkins from authenticated, anon;
grant select, delete on public.day_checkins to authenticated;
grant insert (user_id, date, eating, eating_note, rest, training_note, updated_at) on public.day_checkins to authenticated;
-- (user_id and date too: an upsert sets every column it sends; the policy keeps rows your own.)
grant update (user_id, date, eating, eating_note, rest, training_note, updated_at) on public.day_checkins to authenticated;
