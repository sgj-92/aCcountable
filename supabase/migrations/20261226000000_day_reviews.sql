-- A coach's review of one day of someone's diary: a verdict and an optional comment. One per
-- coach per day (reviewing again replaces it). Written only by the coach edge function, which
-- checks the coach link and the date they share from, and notifies the diary's owner.
create table if not exists public.day_reviews (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  coach_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  verdict text not null check (verdict in ('great', 'good', 'mixed', 'off')),
  comment text check (comment is null or char_length(comment) between 1 and 1000),
  -- The coach's name when they reviewed, to show without reading their profile.
  coach_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, coach_id, date)
);

create index if not exists day_reviews_owner_date on public.day_reviews (owner_id, date);

alter table public.day_reviews enable row level security;

-- The diary's owner and the coach can read it, while the coach link exists.
drop policy if exists "Read own reviews" on public.day_reviews;
create policy "Read own reviews" on public.day_reviews
  for select to authenticated
  using (
    (select auth.uid()) in (owner_id, coach_id)
    and exists (
      select 1 from public.coach_links l
      where l.owner_id = day_reviews.owner_id and l.coach_id = day_reviews.coach_id
    )
  );

revoke insert, update, delete on public.day_reviews from anon, authenticated;
