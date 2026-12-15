-- Accountability groups: people on the same journey who see each other's day (food, training,
-- steps and weigh-ins). You join with the group's code. Everyone in a group sees everyone,
-- from the date each member shares from (the day they joined unless they chose to share
-- their history too).
--
-- Reading another member's data goes through the `groups` edge function (service role, after
-- checking both people are in the group), as coach access does: no diary table's row-level
-- security changes, so your own queries never pick up anyone else's rows.

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  code text not null unique check (code ~ '^[A-Z0-9]{8}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  -- Others see this member's data from this date; null: all of it.
  visible_from date,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user on public.group_members (user_id);

-- A high five for someone's day.
create table public.group_cheers (
  group_id uuid not null references public.groups (id) on delete cascade,
  from_id uuid not null references auth.users (id) on delete cascade,
  to_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  created_at timestamptz not null default now(),
  primary key (group_id, from_id, to_id, date),
  check (from_id <> to_id)
);
create index group_cheers_to on public.group_cheers (group_id, to_id, date);

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_cheers enable row level security;

-- You see your own memberships and the groups they're in; changes go through the function.
create policy "Read own memberships" on public.group_members
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Read own groups" on public.groups
  for select to authenticated
  using (id in (select m.group_id from public.group_members m where m.user_id = (select auth.uid())));
create policy "Read own cheers" on public.group_cheers
  for select to authenticated using ((select auth.uid()) in (from_id, to_id));

-- Steps per day, read from Apple Health / Health Connect.
create table public.daily_steps (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  steps integer not null check (steps between 0 and 200000),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);
alter table public.daily_steps enable row level security;
create policy "Own steps" on public.daily_steps
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- The day's calorie and protein target as the app worked it out (it depends on weeks of data,
-- so the group view shows what the person sees rather than working it out again).
create table public.day_targets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  kcal integer not null check (kcal between 0 and 20000),
  protein_g integer not null check (protein_g between 0 and 2000),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);
alter table public.day_targets enable row level security;
create policy "Own targets" on public.day_targets
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ───────────── a group's code also works as the sign-up code ─────────────
-- So someone new can be sent one code: it creates their login and puts them in the group.

create or replace function public.clean_group_code(code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(upper(coalesce(code, '')), '[^A-Z0-9]', '', 'g');
$$;

-- The group a code is for (its name and size), to show before joining. Null when there's none.
create or replace function public.group_for_code(code text)
returns table (name text, members integer)
language sql
stable
security definer
set search_path = ''
as $$
  select g.name, (select count(*)::integer from public.group_members m where m.group_id = g.id)
  from public.groups g
  where g.code = public.clean_group_code(group_for_code.code);
$$;
revoke all on function public.group_for_code(text) from public;
grant execute on function public.group_for_code(text) to anon, authenticated;

create or replace function public.check_signup_code(code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.signup_codes s
    where upper(btrim(s.code)) = upper(btrim(check_signup_code.code))
      and (s.max_uses is null or s.uses < s.max_uses)
      and (s.expires_at is null or s.expires_at > now())
  ) or exists (
    select 1 from public.groups g
    where g.code = public.clean_group_code(check_signup_code.code)
      and (select count(*) from public.group_members m where m.group_id = g.id) < 50
  );
$$;

create or replace function public.require_signup_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  given text := upper(btrim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')));
begin
  -- People invited from the Supabase dashboard don't need a code.
  if new.invited_at is not null then
    return new;
  end if;

  update public.signup_codes s
     set uses = s.uses + 1
   where upper(btrim(s.code)) = given
     and (s.max_uses is null or s.uses < s.max_uses)
     and (s.expires_at is null or s.expires_at > now());

  if not found and not exists (
    select 1 from public.groups g
    where g.code = public.clean_group_code(given)
      and (select count(*) from public.group_members m where m.group_id = g.id) < 50
  ) then
    raise exception 'invalid invite code' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Signed up with a group's code: they're in the group, sharing from today.
create or replace function public.join_group_from_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  gid uuid;
begin
  select g.id into gid from public.groups g
   where g.code = public.clean_group_code(new.raw_user_meta_data ->> 'invite_code');
  if gid is not null then
    insert into public.group_members (group_id, user_id, role, visible_from)
    values (gid, new.id, 'member', current_date)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists join_group_from_signup on auth.users;
create trigger join_group_from_signup
  after insert on auth.users
  for each row execute function public.join_group_from_signup();
