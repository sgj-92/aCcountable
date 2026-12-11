-- Invite-only sign-up. New accounts need a code from this table (matched
-- ignoring case and spaces); existing
-- accounts are untouched. No code is created here, so sign-up is closed until
-- one is added, e.g. in the SQL editor:
--   insert into public.signup_codes (code, max_uses, note) values ('PADEL24', 15, 'Friends');
create table if not exists public.signup_codes (
  code text primary key check (btrim(code) <> ''),
  note text,
  max_uses integer check (max_uses is null or max_uses >= 0),
  uses integer not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

-- RLS on with no policies: the app can't list or read codes, only check one.
alter table public.signup_codes enable row level security;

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
  );
$$;

revoke all on function public.check_signup_code(text) from public;
grant execute on function public.check_signup_code(text) to anon, authenticated;

-- Runs inside the sign-up insert, so a missing, used-up or expired code stops
-- the account being created, and a failed sign-up gives the use back.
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

  if not found then
    raise exception 'invalid invite code' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists require_signup_code on auth.users;
create trigger require_signup_code
  before insert on auth.users
  for each row execute function public.require_signup_code();
