-- Coach / PT access: read-only access to a person's diary, training and weight, granted by invite.
-- All reading happens in the `coach` edge function (service role, checking the link), so no
-- table's own row-level security changes and a coach's own diary never mixes with a client's.

create table public.coach_invites (
  code text primary key check (char_length(code) between 8 and 32),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz
);

create table public.coach_links (
  owner_id uuid not null references auth.users (id) on delete cascade,
  coach_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, coach_id),
  check (owner_id <> coach_id)
);

alter table public.coach_invites enable row level security;
alter table public.coach_links enable row level security;

-- You see your own invites and both sides of your links; changes go through the function.
create policy "Read own invites" on public.coach_invites
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Read own links" on public.coach_links
  for select to authenticated using ((select auth.uid()) in (owner_id, coach_id));

create index coach_links_coach on public.coach_links (coach_id);
