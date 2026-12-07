-- People who keep you accountable: coaches, and supporters (friends, a support group). An invite
-- can be one-way (they see your diary) or mutual (you see each other's). A link is still one
-- direction (owner's diary → viewer); a mutual connection is two links.
alter table public.coach_invites add column if not exists mutual boolean not null default false;
alter table public.coach_invites add column if not exists kind text not null default 'coach'
  check (kind in ('coach', 'support'));
alter table public.coach_links add column if not exists kind text not null default 'coach'
  check (kind in ('coach', 'support'));

-- Phones to notify (Expo push tokens). Each person manages their own.
create table public.push_tokens (
  token text primary key check (char_length(token) between 10 and 200),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);
create index push_tokens_user on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
create policy "Own push tokens" on public.push_tokens
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- A phone's token belongs to whoever is signed in on it now (someone else may have used it before).
create or replace function public.claim_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  insert into public.push_tokens (token, user_id, platform, updated_at)
  values (p_token, auth.uid(), p_platform, now())
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end;
$$;
revoke all on function public.claim_push_token(text, text) from public, anon;
grant execute on function public.claim_push_token(text, text) to authenticated;
