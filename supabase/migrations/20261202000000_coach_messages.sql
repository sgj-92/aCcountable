-- Messages between a person and their coach, optionally about something in the diary
-- (a day, meal, food, session or weight). Only the two people in a thread can read or send,
-- and only while the coach link exists; removing a coach ends their access to the thread too.

create table public.coach_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  coach_id uuid not null references auth.users (id) on delete cascade,
  sender text not null check (sender in ('coach', 'client')),
  body text not null check (char_length(body) between 1 and 2000),
  -- What it's about: { type: 'day'|'meal'|'food'|'session'|'weight', date, label }.
  context jsonb check (context is null or jsonb_typeof(context) = 'object'),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index coach_messages_thread on public.coach_messages (owner_id, coach_id, created_at);

alter table public.coach_messages enable row level security;

create policy "Read own threads" on public.coach_messages
  for select to authenticated
  using (
    (select auth.uid()) in (owner_id, coach_id)
    and exists (
      select 1 from public.coach_links l
      where l.owner_id = coach_messages.owner_id and l.coach_id = coach_messages.coach_id
    )
  );

create policy "Send in own threads" on public.coach_messages
  for insert to authenticated
  with check (
    read_at is null
    and exists (
      select 1 from public.coach_links l
      where l.owner_id = coach_messages.owner_id and l.coach_id = coach_messages.coach_id
    )
    and (
      (sender = 'coach' and coach_id = (select auth.uid()))
      or (sender = 'client' and owner_id = (select auth.uid()))
    )
  );

-- Marking messages read is the only change allowed: read_at, by someone in the thread.
create policy "Mark read" on public.coach_messages
  for update to authenticated
  using ((select auth.uid()) in (owner_id, coach_id))
  with check ((select auth.uid()) in (owner_id, coach_id));
revoke update on public.coach_messages from anon, authenticated;
grant update (read_at) on public.coach_messages to authenticated;

-- Live updates in an open thread.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.coach_messages;
  end if;
end $$;
