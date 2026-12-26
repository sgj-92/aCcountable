-- Day notes: anything you want to jot down on a day, for yourself. Private: unlike the day written
-- out as a diary (day_notes), nobody you share with sees these.
create table if not exists public.private_notes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  body text not null check (char_length(body) between 1 and 5000),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);

alter table public.private_notes enable row level security;

drop policy if exists "Own notes" on public.private_notes;
create policy "Own notes" on public.private_notes
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
