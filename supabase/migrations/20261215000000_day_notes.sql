-- A day written out in your own words (diary-only days), kept exactly as typed.
create table public.day_notes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);

alter table public.day_notes enable row level security;
create policy "day_notes: read own" on public.day_notes
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "day_notes: insert own" on public.day_notes
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "day_notes: update own" on public.day_notes
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "day_notes: delete own" on public.day_notes
  for delete to authenticated using ((select auth.uid()) = user_id);
